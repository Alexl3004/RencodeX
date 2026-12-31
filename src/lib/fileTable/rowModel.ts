// rowModel.ts — ce que la ligne de la future LISTE (FileListRow.svelte) affiche, calculé sans UI. Pur :
// aucune dépendance Svelte / Tauri, donc testable seul (tests/rowModel.test.ts).
//
//  - Sous-ligne : « type · SxxExx · résolution · codec vidéo · durée · conteneur · codec audio ».
//  - Libellé de langues : « fre +7 » (première langue + nombre de masquées).
//  - Découpage du nom : met le numéro d'épisode en gras sans toucher au texte (la concaténation des
//    segments redonne toujours le nom d'origine).
//
// Réutilise `rowSignals.ts` (mediaKindBadge, codecShortLabel, langChips) et `autoPreset.ts`
// (sourceInfo) : aucune règle n'est dupliquée ici, seulement de l'assemblage.

import type { AppFile, CleanedName } from "#lib/stores/types";
import { contradictedResolution } from "#lib/stores/naming";
import { nameBreakdown } from "#lib/inspector/analysisModel";
import { sourceInfo } from "#lib/stores/encoding/autoPreset";
import type { ProfileKey } from "#lib/stores/encoding/contentProfiles";
import type { SublineFieldId } from "#lib/stores/app/queueDisplayModel";
import { codecShortLabel, mediaKindBadge, type LangChips } from "./rowSignals";

// ── Durée compacte ───────────────────────────────────────────────────────────

/**
 * Durée compacte, même écriture que `formatDuration` (en-tête de l'inspecteur) mais sans les
 * secondes au-delà d'une heure : « 4m 12s », « 1h 05m », « 42s » (espace insécable : jamais coupée en fin de ligne).
 */
export function shortDuration(secs: number): string {
  const total = Math.max(0, Math.floor(secs));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h\u00a0${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m\u00a0${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

// ── Conteneur et codec audio de la source ────────────────────────────────────

const CONTAINER_LABEL: Record<string, string> = {
  matroska: "MKV",
  webm: "WebM",
  mov: "MP4",
  mp4: "MP4",
  avi: "AVI",
  mpegts: "TS",
  mpeg: "MPEG",
  asf: "WMV",
  flv: "FLV",
  ogg: "OGG",
};

/**
 * Conteneur de la source en texte court. `file.container` est le `format_name` brut de ffprobe, qui peut
 * être une liste (« matroska,webm », « mov,mp4,m4a,3gp,3g2,mj2 ») : on prend la première famille connue.
 * Repli sur l'extension du fichier ; chaîne vide si rien n'est exploitable (le segment est alors omis).
 */
export function containerLabel(file: Pick<AppFile, "container" | "filename">): string {
  const raw = (file.container ?? "").trim().toLowerCase();
  if (raw) {
    const tokens = raw.split(/[,/]/).map((t) => t.trim()).filter(Boolean); // « matroska,webm » ou « Matroska / WebM »
    for (const t of tokens) if (CONTAINER_LABEL[t]) return CONTAINER_LABEL[t];
    if (tokens[0]) return tokens[0].toUpperCase();
  }
  const m = /\.([a-z0-9]{2,5})$/i.exec(file.filename ?? "");
  return m ? (CONTAINER_LABEL[m[1].toLowerCase()] ?? m[1].toUpperCase()) : "";
}

const AUDIO_CODEC_LABEL: Record<string, string> = {
  aac: "AAC",
  ac3: "AC3",
  eac3: "E-AC3",
  dts: "DTS",
  truehd: "TrueHD",
  flac: "FLAC",
  opus: "Opus",
  vorbis: "Vorbis",
  mp3: "MP3",
  mp2: "MP2",
  pcm: "PCM",
};

/**
 * Codec de la première piste audio de la source (celle qui compte pour un coup d'œil), via
 * `sourceInfo().audioCodecs` (déjà normalisé : « pcm_s16le » → « pcm »). Chaîne vide sans audio.
 */
export function audioCodecLabel(file: Pick<AppFile, "streams">): string {
  const first = sourceInfo(file.streams ?? []).audioCodecs[0];
  if (!first) return "";
  return AUDIO_CODEC_LABEL[first] ?? first.toUpperCase();
}

// ── Sous-ligne ───────────────────────────────────────────────────────────────

export type SublineInput = Pick<AppFile, "streams" | "duration_secs" | "container" | "filename" | "cleaned">;

export const SUBLINE_SEP = " · ";

export interface SublineOptions {
  /** Ne pas répéter SxxExx : le nom affiché sur la ligne 1 le contient déjà. */
  omitEpisode?: boolean;
  /** Infos à garder (Paramètres › Apparence › Affichage de la file) ; absent = toutes. */
  fields?: Readonly<Record<SublineFieldId, boolean>>;
}

/**
 * Segments de la ligne 2, dans l'ordre : type · SxxExx · résolution · codec vidéo · durée · conteneur ·
 * codec audio. Les segments inconnus (« — », 0 s, chaîne vide) sont omis, jamais remplacés par un tiret.
 * Le type vient toujours de `detectProfileKey(file)` : l'appelant le passe (`kind`), ce module ne
 * redécide rien. `omitEpisode` : le nom affiché montre déjà l'épisode (en gras), la ligne 2 ne le répète pas.
 */
export function sublineParts(file: SublineInput, kind: ProfileKey, opts: SublineOptions = {}): string[] {
  const codec = codecShortLabel(file);
  const on = (id: SublineFieldId) => !opts.fields || opts.fields[id];
  return [
    on("kind") ? mediaKindBadge(kind).label : "",
    opts.omitEpisode || !on("episode") ? "" : file.cleaned?.season_episode,
    on("resolution") ? contradictedResolution(file.cleaned?.resolution ?? "", file.streams ?? []) || file.cleaned?.resolution : "",
    on("codec") && codec !== "—" ? codec : "",
    on("duration") && file.duration_secs > 0 ? shortDuration(file.duration_secs) : "",
    on("container") ? containerLabel(file) : "",
    on("audio") ? audioCodecLabel(file) : "",
  ].filter((p): p is string => Boolean(p));
}

/** Texte de la ligne 2 (« Série · S01E03 · 1080p · HEVC · 42m10 · MKV · E-AC3 »). */
export function sublineText(file: SublineInput, kind: ProfileKey, opts: SublineOptions = {}): string {
  return sublineParts(file, kind, opts).join(SUBLINE_SEP);
}

/**
 * Ligne 2 en deux morceaux : `lead` = libellé du type (toujours présent), `rest` = le reste, sans le
 * séparateur de tête (chaîne vide s'il n'y a rien d'autre). Sert à coller le marqueur de détection
 * (✓ / ✎ / ?) au type sans réécrire le texte : `lead + (rest ? SUBLINE_SEP + rest : "")` === `sublineText`.
 */
export function sublineSplit(file: SublineInput, kind: ProfileKey, opts: SublineOptions = {}): { lead: string; rest: string } {
  // Type masqué : pas de tête (le marqueur de détection n'a plus où se coller), tout passe dans `rest`.
  if (opts.fields && !opts.fields.kind) return { lead: "", rest: sublineParts(file, kind, opts).join(SUBLINE_SEP) };
  const [lead = "", ...rest] = sublineParts(file, kind, opts);
  return { lead, rest: rest.join(SUBLINE_SEP) };
}

// ── Libellé de langues (« fre +7 ») ──────────────────────────────────────────

/**
 * Résumé d'une colonne de langues pour la pastille de la liste : première langue active puis « +N »
 * pour toutes les autres (N = langues totales − 1, exclues comprises). Aucune langue → « — ».
 * `chips` / `more` viennent de `langChips()` : avec `capacity = 1`, `chips[0]` est la première langue
 * active (les actives passent avant les exclues) et `more` le reste.
 */
export function langSummaryLabel(b: Pick<LangChips, "chips" | "more" | "empty" | "kept">): string {
  if (b.empty || b.chips.length === 0) return "—";
  // Une langue retirée de la sortie ne compte plus ; si tout est retiré, on montre ce que contient la source.
  const rest = b.kept ? b.kept - 1 : b.chips.length - 1 + b.more;
  const first = b.chips[0].code === "und" ? "inconnue" : b.chips[0].code;
  return rest > 0 ? `${first} +${rest}` : first;
}

// ── Découpage du nom (épisode en gras) ───────────────────────────────────────

export interface NameSegment {
  text: string;
  /** Numéro d'épisode (SxxExx, 1x03…) : affiché en gras. */
  strong: boolean;
}

// SxxExx (+ multi-épisodes S01E01E02 / S01E01-E02), ou « 1x03 ». Bornes : pas collé à un mot.
const EPISODE_RE = /(?<![A-Za-z0-9])(?:S\d{1,3}[ ._-]?E\d{1,4}(?:[-E]E?\d{1,4})*|\d{1,2}x\d{2,3})(?![A-Za-z0-9])/i;

/**
 * Découpe `name` en segments pour mettre le numéro d'épisode en gras. Garanties :
 *  - la concaténation des `text` redonne exactement `name` ;
 *  - jamais de segment vide ;
 *  - un nom sans numéro d'épisode (film) donne un seul segment non gras ;
 *  - seule la première occurrence est mise en gras.
 * Quand `season_episode` (nom nettoyé, ex. « S01E03 ») est fourni, on le cherche d'abord tel quel
 * (insensible à la casse) : c'est la valeur que la sous-ligne affiche aussi, donc la plus fiable.
 */
export function splitNameForEpisode(name: string, seasonEpisode?: string): NameSegment[] {
  if (!name) return [];
  let start = -1;
  let len = 0;

  const se = (seasonEpisode ?? "").trim();
  if (se) {
    const i = name.toLowerCase().indexOf(se.toLowerCase());
    if (i >= 0) {
      start = i;
      len = se.length;
    }
  }
  if (start < 0) {
    const m = EPISODE_RE.exec(name);
    if (m) {
      start = m.index;
      len = m[0].length;
    }
  }
  if (start < 0) return [{ text: name, strong: false }];

  const out: NameSegment[] = [];
  if (start > 0) out.push({ text: name.slice(0, start), strong: false });
  out.push({ text: name.slice(start, start + len), strong: true });
  if (start + len < name.length) out.push({ text: name.slice(start + len), strong: false });
  return out;
}

/**
 * File groupée par œuvre : le titre de la série est déjà dans l'en-tête du groupe. On affiche donc le nom à partir du
 * numéro d'épisode (« S01E03 VOSTFR 1080P… »), pour que la partie qui distingue les fichiers ne soit plus tronquée.
 * Segments de `splitNameForEpisode` sans le préfixe ; inchangés s'il n'y a pas d'épisode ou rien avant lui (film, nom
 * qui commence par l'épisode).
 */
export function episodeFirstSegments(segments: readonly NameSegment[]): NameSegment[] {
  const i = segments.findIndex((s) => s.strong);
  return i > 0 ? segments.slice(i) : [...segments];
}

// ── Colonne Résolution (mode « une ligne ») ──────────────────────────────────

/** Résolution courte de la source pour la colonne de la liste : « 2160p », « 1080p », « 720p », « 480p » ; « — » si inconnue. */
export function resolutionCell(file: Pick<AppFile, "streams">): string {
  return sourceInfo(file.streams ?? []).resolution ?? "—";
}

// ── En-tête de groupe ────────────────────────────────────────────────────────

/** Monogramme d'une œuvre (« Breaking Bad » → « BB », « Dune » → « DU ») : repère visuel sans image distante (CSP). */
export function monogram(title: string): string {
  const words = title.normalize("NFD").replace(/\p{M}+/gu, "").match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0) return "?";
  if (words.length === 1) return (words[0] ?? "").slice(0, 2).toUpperCase();
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase();
}

// ── Titre d'épisode (option « Titre dans les lignes › Épisode ») ─────────────

/**
 * Titre de l'épisode lu dans le nom SOURCE : le texte qui suit le numéro d'épisode (SxxExx), jusqu'au champ reconnu
 * suivant (résolution, source, codec…) ou à un crochet / une parenthèse. « Show - S01E03 - The School's Goddess.mkv »
 * → « The School's Goddess ». Points et soulignés deviennent des espaces (« Show.S01E03.The.Title.1080p »).
 * Vide si le nom n'a pas d'épisode reconnu ou rien après lui. Affichage seulement : le nom de sortie n'en dépend pas.
 */
export function episodeTitleOf(filename: string, cleaned: CleanedName | undefined | null): string {
  if (!filename || !cleaned?.season_episode) return "";
  const { segments } = nameBreakdown(filename, cleaned);
  const at = segments.findIndex((s) => s.kind === "field" && s.field === "season_episode");
  if (at < 0) return "";
  let out = "";
  for (const s of segments.slice(at + 1)) {
    if (s.kind === "field") break;
    if (s.kind === "sep" && /[[\](){}]/.test(s.text)) break;
    out += s.text;
  }
  const title = out.replace(/[._]+/g, " ").replace(/\s+/g, " ").replace(/^[\s\-–—:,+]+|[\s\-–—:,+]+$/g, "");
  return /[\p{L}]/u.test(title) ? title : "";
}

/** Durée en horloge (« 23:40 », « 1:05:12 ») pour le badge posé sur l'image ; vide si inconnue. */
export function durationClock(secs: number): string {
  const t = Math.round(secs);
  if (!(t > 0)) return "";
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
