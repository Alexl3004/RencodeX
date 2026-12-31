/**
 * Détection distante, côté données : quoi envoyer à `lookup_kinds` et comment ranger un verdict reçu.
 *
 * Pur (aucune dépendance Svelte / Tauri) : le store fait les `invoke` / `listen` / minuteries et délègue
 * ici tout ce qui se décide. Aucune décision de type de contenu ici non plus : le verdict est seulement
 * STOCKÉ sur `AppFile` (`remote_kind`, `remote_state`) puis `resolveDetection` le lit.
 */
import { isPersonal } from "./personalVideo";
import type { AppFile, DetectionSource, KindLookup, MediaKind, RemoteMediaType } from "../types";
import { detectProfileKey, PROFILE_LABELS, type ProfileKey } from "../encoding/contentProfiles";
import { normalizeTitle } from "./animationTitles";
import { looksLikeEpisode } from "./mediaKind";
import { isRemoteKindResult } from "./remoteKind";
import { canSetContentKind, reapplyAuto, type AutoPresetFor } from "./presetAssign";
import { resolveDetection } from "./resolveDetection";

/** Délai au bout duquel un lot sans réponse bascule en « injoignable » (le Rust a son propre budget de 60 s). */
export const LOOKUP_FRONT_TIMEOUT_MS = 60_000;

/** Une recherche envoyée à `lookup_kinds` (miroir de `LookupQuery` côté Rust : titre BRUT, normalisé côté Rust). */
export interface LookupQueryOut {
  path: string;
  title: string;
  year: number | null;
  media_type: RemoteMediaType | null;
}

export interface LookupPlan {
  /** Une recherche par (type, titre normalisé, année) distincts. */
  queries: LookupQueryOut[];
  /** Chemin représentant d'une recherche → tous les fichiers qu'elle couvre (le Rust ne connaît que le représentant). */
  groups: Map<string, string[]>;
}

/** Épisode générique (« Episode 03 », « E03 », « 12 ») : inutilisable comme titre d'œuvre. */
const GENERIC_TITLE_RE = /^(?:e(?:p(?:isode)?)?\.?\s*\d+|\d{1,4})$/i;
/** Lettre de lecteur Windows (« C: »). */
const DRIVE_RE = /^[A-Za-z]:$/;
/** Dossier de saison (« Season 1 », « Saison 02 », « S01 », « Specials ») : on remonte d'un cran. */
const SEASON_DIR_RE = /^(?:(?:season|saison|series|s)\s*\.?\s*\d+|specials?|extras?)$/i;

/** Titre à chercher : titre nettoyé, sinon premier dossier parent qui n'est pas un dossier de saison. */
export function lookupTitleOf(f: Pick<AppFile, "cleaned" | "path">): string | null {
  const own = (f.cleaned?.title ?? "").trim();
  if (own.length >= 2 && !GENERIC_TITLE_RE.test(own)) return own;
  // « C: » (lettre de lecteur) n'est jamais un titre.
  const parents = f.path.split(/[\\/]+/).filter((d) => d && !DRIVE_RE.test(d)).slice(0, -1).reverse();
  const dir = parents.find((d) => !SEASON_DIR_RE.test(d.trim()));
  const t = (dir ?? "").trim();
  return t.length >= 2 && !GENERIC_TITLE_RE.test(t) ? t : null;
}

function yearOf(f: Pick<AppFile, "cleaned">): number | null {
  const m = /\d{4}/.exec(f.cleaned?.year ?? "");
  return m ? Number(m[0]) : null;
}

/** `tv` si marqueur d'épisode ou durée d'épisode, `movie` si année + long métrage, sinon inconnu (`null` = « any »). */
function mediaTypeOf(f: AppFile): RemoteMediaType | null {
  if (f.cleaned?.season_episode || looksLikeEpisode(f)) return "tv";
  if (yearOf(f) !== null && f.duration_secs > 50 * 60) return "movie";
  return null;
}

/** Fichier à interroger : prêt, sans verdict, base pas déjà déclarée injoignable pour lui. */
export function needsLookup(f: AppFile): boolean {
  if (isPersonal(f)) return false; // rien à chercher, et le nom d'une vidéo personnelle ne sort pas du PC
  return f.status === "ready" && !f.remote_kind && f.remote_state !== "unreachable";
}

/**
 * Prépare le lot : fichiers éligibles hors `skip` (déjà en attente), dédoublonnés par
 * (type, titre normalisé, année). La normalisation TS ne sert qu'au dédoublonnage : le Rust renormalise
 * pour la clé de cache (une divergence ne coûte qu'une requête de moins ou de plus, jamais un mauvais verdict).
 */
export function buildLookupPlan(
  files: readonly AppFile[],
  skip: ReadonlySet<string> = new Set(),
  eligible: (f: AppFile) => boolean = needsLookup,
): LookupPlan {
  const byKey = new Map<string, string[]>();
  const queries: LookupQueryOut[] = [];
  const groups = new Map<string, string[]>();
  for (const f of files) {
    if (skip.has(f.path) || !eligible(f)) continue;
    const title = lookupTitleOf(f);
    if (!title) continue;
    const media_type = mediaTypeOf(f);
    const year = yearOf(f);
    const key = `${media_type ?? "any"}|${normalizeTitle(title)}|${year ?? ""}`;
    const members = byKey.get(key);
    if (members) {
      members.push(f.path);
      continue;
    }
    const list = [f.path];
    byKey.set(key, list);
    groups.set(f.path, list);
    queries.push({ path: f.path, title, year, media_type });
  }
  return { queries, groups };
}

/**
 * « Relancer la détection » : recherches de ces fichiers-là, qu'ils aient déjà un verdict, une base
 * déclarée injoignable ou rien. Seuls les fichiers dont le type peut encore changer (`canSetContentKind` :
 * prêts, hors file / encodage / terminés) et dont on tire un titre sont retenus ; `skip` = déjà en attente.
 */
export function buildRefreshPlan(files: readonly AppFile[], paths: ReadonlySet<string>, skip: ReadonlySet<string> = new Set()): LookupPlan {
  return buildLookupPlan(files, skip, (f) => paths.has(f.path) && canSetContentKind(f));
}

// ── Application d'un verdict ──────────────────────────────────────────────────

/** Ce qui a visiblement changé pour un fichier à l'arrivée d'un verdict (sert à la ligne de journal). */
export interface DetectionChange {
  path: string;
  filename: string;
  kind: MediaKind;
  animation: boolean;
  source: DetectionSource;
  profileBefore: ProfileKey;
  profileAfter: ProfileKey;
  presetChanged: boolean;
  nameChanged: boolean;
}

export interface ApplyResult {
  files: AppFile[];
  /** Fichiers dont le type / profil / préréglage / nom a changé (les verdicts qui confirment l'heuristique n'y sont pas). */
  changes: DetectionChange[];
  /** Fichiers dont le verdict ou l'état a été écrit. */
  stored: number;
}

export interface ApplyDeps {
  autoPresetFor: AutoPresetFor;
  /** Nom de sortie calculé (réglages courants) ; absent = les noms ne sont jamais recalculés. */
  nameFor?: (f: AppFile) => string;
}

const SOURCE_LABELS: Record<DetectionSource, string> = {
  override: "manuel",
  remote: "base distante",
  heuristic: "heuristique",
};

/** Ligne de journal : « Détection mise à jour · <nom> · <type> (<source>) ». */
export function describeChange(c: DetectionChange): string {
  return `Détection mise à jour · ${c.filename} · ${PROFILE_LABELS[c.profileAfter]} (${SOURCE_LABELS[c.source]})`;
}

/**
 * Range le résultat d'une recherche sur `paths`, puis rejoue l'attribution automatique de ces fichiers-là.
 *
 * Garde-fous :
 *  - un fichier en file / en cours / terminé (ou pas encore analysé) n'est JAMAIS modifié : ni verdict, ni préréglage, ni nom ;
 *  - un préréglage choisi à la main n'est jamais recalculé ; un nom de sortie édité à la main non plus ;
 *  - `disabled` / `pending`, un verdict mal formé : aucun effet ;
 *  - `unreachable` : écrit seulement sur les fichiers SANS verdict (un verdict déjà obtenu n'est pas dégradé).
 */
export function applyKindLookup(
  files: AppFile[],
  paths: ReadonlySet<string>,
  lookup: KindLookup,
  deps: ApplyDeps,
): ApplyResult {
  const none: ApplyResult = { files, changes: [], stored: 0 };
  let patch: ((f: AppFile) => AppFile | null) | null = null;

  if (lookup.state === "resolved") {
    const r = lookup.remote;
    if (!isRemoteKindResult(r)) return none;
    patch = (f) => (f.remote_kind && JSON.stringify(f.remote_kind) === JSON.stringify(r) && f.remote_state === "resolved"
      ? null
      : { ...f, remote_kind: r, remote_state: "resolved" });
  } else if (lookup.state === "unreachable") {
    patch = (f) => (f.remote_kind || f.remote_state === "unreachable" ? null : { ...f, remote_state: "unreachable" });
  }
  if (!patch) return none;

  const before = new Map<string, AppFile>();
  const touched = new Set<string>();
  const stored = files.map((f) => {
    if (!paths.has(f.path) || !canSetContentKind(f)) return f;
    const next = patch!(f);
    if (!next) return f;
    before.set(f.path, f);
    touched.add(f.path);
    return next;
  });
  if (touched.size === 0) return none;
  // Base injoignable : rien ne change côté détection (l'heuristique décide déjà), inutile de rejouer.
  if (lookup.state === "unreachable") return { files: stored, changes: [], stored: touched.size };

  const re = reapplyAuto(stored, deps.autoPresetFor, { nameFor: deps.nameFor, only: touched });
  // Le verdict entre dans le nom (année TMDB d'une fiche exacte / proche, titre TMDB selon le réglage) : le nom est
  // recalculé même si le préréglage automatique n'a pas changé. Un nom édité à la main n'est jamais touché.
  if (deps.nameFor) {
    const nameFor = deps.nameFor;
    re.files = re.files.map((f) => {
      if (!touched.has(f.path) || !f.cleaned || f.output_name_edited === true) return f;
      const name = nameFor(f);
      return name === f.output_name ? f : { ...f, output_name: name };
    });
  }
  const presetChanged = new Set(re.changedPaths);
  const changes: DetectionChange[] = [];
  for (const f of re.files) {
    const old = before.get(f.path);
    if (!old) continue;
    const profileBefore = detectProfileKey(old);
    const profileAfter = detectProfileKey(f);
    const nameChanged = f.output_name !== old.output_name;
    const preset = presetChanged.has(f.path);
    if (profileBefore === profileAfter && !preset && !nameChanged) continue;
    const d = resolveDetection(f);
    changes.push({
      path: f.path, filename: f.filename, kind: d.kind, animation: d.animation, source: d.source,
      profileBefore, profileAfter, presetChanged: preset, nameChanged,
    });
  }
  return { files: re.files, changes, stored: touched.size };
}
