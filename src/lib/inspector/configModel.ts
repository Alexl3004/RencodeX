// configModel.ts — logique pure de l'onglet « Configuration » en multi-sélection (lot C4a).
//
// Aucune dépendance Svelte / Tauri / store : ce qui dépend de l'état de l'application (réglages d'un
// préréglage, règles automatiques, éligibilité d'un fichier) arrive par `PreviewDeps`, construit par
// ConfigurationTab. C4a n'ÉCRIT RIEN : le brouillon (`PendingConfig`) ne sert qu'à l'aperçu du récapitulatif.
//
// Format « distincts » : on réutilise `summarizeDistinct` de infosModel (C1) — une seule définition,
// donc « HEVC » (1 valeur) ou « 2 distincts (A, B) » / « 5 distincts (A, B, C…) » (+ infobulle).

import { keepsAllLangs } from "#lib/stores/encoding/allLangs";
import { CUSTOM_PRESET } from "#lib/stores/encoding/filePreset";
import type { AppFile, StreamInfo } from "#lib/stores/types";
import { detectProfileKey, PROFILE_LABELS, type ProfileKey } from "#lib/stores/encoding/contentProfiles";
import type { RecapItem } from "#lib/stores/encoding/profileRecap";
import { effectiveLangs } from "#lib/fileTable/langs";
import { cleanDir } from "#lib/stores/files/outputDir";
import { MAX_SHOWN_DISTINCT, summarizeDistinct, type DistinctSummary } from "./infosModel";

// ── Brouillon ────────────────────────────────────────────────────────────────

/** Choix du sélecteur « Type de média » : un ProfileKey, ou « auto » (retour à la détection). */
export type TypeChoice = ProfileKey | "auto";

/**
 * Modifications en attente (local à ConfigurationTab, jamais écrit dans un store en C4a).
 * Champ ABSENT = « Conserver par fichier ». `presetOverride: null` = « Par défaut » (réglages globaux).
 * C4b : `langsOverride` (absent = Conserver) + `undAudioLang` / `undSubsLang` (code ISO 639-2 assignable ;
 * absent / null = aucune assignation). L'UND n'existe qu'en mode Forcer des langues : repasser en Conserver
 * l'efface (`withoutLangs`).
 */
export interface PendingConfig {
  typeOverride?: TypeChoice;
  presetOverride?: string | null;
  langsOverride?: { audio: string[]; subs: string[] };
  undAudioLang?: string | null;
  undSubsLang?: string | null;
  /** Dossier de sortie imposé : absent = « Conserver par fichier » ; `null` = dossier global ; chaîne = ce dossier. */
  outputDirOverride?: string | null;
}

export function hasPending(p: PendingConfig): boolean {
  return (
    p.typeOverride !== undefined || p.presetOverride !== undefined || p.langsOverride !== undefined
    || p.outputDirOverride !== undefined
    || !!p.undAudioLang || !!p.undSubsLang
  );
}

/** Brouillon sans la partie « Langues » (retour en Conserver). */
export function withoutLangs(p: PendingConfig): PendingConfig {
  const { langsOverride: _l, undAudioLang: _a, undSubsLang: _s, ...rest } = p;
  return rest;
}

/** Signature d'une sélection : ordre + chemins. Différente → le brouillon est abandonné. */
export function targetsSignature(paths: readonly string[]): string {
  return paths.join("\u0000");
}

// ── Agrégats « valeurs actuelles » ───────────────────────────────────────────

export interface AggregateOf<T> {
  /** Valeurs distinctes, dans l'ordre d'apparition. */
  values: T[];
  /** Libellés correspondants (même ordre). */
  labels: string[];
  /** Plusieurs valeurs distinctes ? */
  isDistinct: boolean;
}

function aggregateBy<T>(files: readonly AppFile[], pick: (f: AppFile) => T, label: (v: T) => string): AggregateOf<T> {
  const values: T[] = [];
  const labels: string[] = [];
  for (const f of files) {
    const v = pick(f);
    if (values.includes(v)) continue;
    values.push(v);
    labels.push(label(v));
  }
  return { values, labels, isDistinct: values.length > 1 };
}

/** Types de média actuels (détection + corrections), tels que le sélecteur mono les lit. */
export function aggregateTypes(files: readonly AppFile[]): AggregateOf<ProfileKey> {
  return aggregateBy(files, (f) => detectProfileKey(f), (k) => PROFILE_LABELS[k]);
}

/**
 * Préréglage propre au fichier ; `null` = « Par défaut » (aucun, ou préréglage disparu → réglages globaux,
 * comme `filePresetCell`) ; `CUSTOM_PRESET` = paramètres propres au fichier. `knownIds` : ids des préréglages existants.
 */
export function ownPresetId(f: AppFile, knownIds: ReadonlySet<string>): string | null {
  if (f.encode_settings) return CUSTOM_PRESET;
  return f.preset_id && knownIds.has(f.preset_id) ? f.preset_id : null;
}

/** Préréglages actuels. `labelOf(null)` doit rendre le libellé de « Par défaut ». */
export function aggregatePresets(
  files: readonly AppFile[],
  knownIds: ReadonlySet<string>,
  labelOf: (id: string | null) => string,
): AggregateOf<string | null> {
  return aggregateBy(files, (f) => ownPresetId(f, knownIds), labelOf);
}

/** Dossiers de sortie actuels : `null` = dossier global. `labelOf(null)` rend le libellé de « Par défaut ». */
export function aggregateOutputDirs(
  files: readonly AppFile[],
  labelOf: (dir: string | null) => string,
): AggregateOf<string | null> {
  return aggregateBy(files, (f) => cleanDir(f.output_dir), labelOf);
}

/** Texte « distincts » (format C1) pour une liste de libellés. */
export function formatDistinct(labels: readonly string[]): DistinctSummary {
  return summarizeDistinct(labels);
}

// ── Récapitulatif d'encodage agrégé ──────────────────────────────────────────

export interface RecapAggregateRow {
  label: string;
  values: string[];
  isDistinct: boolean;
  /** Texte déjà formulé (lignes « Langues ») ; absent = `formatDistinct(values)`. */
  text?: string;
  title?: string;
}

/** Texte + infobulle d'une ligne de récap, quel que soit son format. */
export function rowDisplay(r: RecapAggregateRow): { label: string; text: string; title?: string } {
  if (r.text !== undefined) return { label: r.label, text: r.text, title: r.title };
  return { label: r.label, ...formatDistinct(r.values) };
}

/**
 * Agrège les récapitulatifs (`profileRecap`) d'un récapitulatif PAR FICHIER, ligne par ligne (même libellé).
 * Les libellés gardent l'ordre de première apparition ; un fichier en copie vidéo n'a pas de ligne « Vitesse »,
 * elle est simplement absente pour lui.
 */
export function aggregateEncodingRecap(perFile: readonly (readonly RecapItem[])[]): RecapAggregateRow[] {
  const rows = new Map<string, string[]>();
  for (const items of perFile) {
    for (const it of items) {
      const vals = rows.get(it.label) ?? [];
      if (it.value && !vals.includes(it.value)) vals.push(it.value);
      rows.set(it.label, vals);
    }
  }
  return [...rows].map(([label, values]) => ({ label, values, isDistinct: values.length > 1 }));
}

// ── Aperçu avec brouillon ────────────────────────────────────────────────────

export interface PreviewDeps {
  /** Récapitulatif du préréglage `presetId` (null = réglages globaux) — `profileRecap(settingsFor(id))`. */
  recapFor(presetId: string | null): RecapItem[];
  /** Récapitulatif des paramètres propres à un fichier (`encode_settings`). */
  recapOf(f: AppFile): RecapItem[];
  /** Règles automatiques — `prefs.autoPresetFor`. Lecture seule. */
  autoPresetFor(streams: StreamInfo[], key: ProfileKey | null): string | null;
  /** Le type du fichier peut-il encore être corrigé ? (`canSetContentKind`) */
  canSetType(f: AppFile): boolean;
  /** Le préréglage du fichier peut-il encore changer ? (`canSetFilePreset`) */
  canSetPreset(f: AppFile): boolean;
}

/** Profil détecté SANS correction manuelle (« Auto »). */
function autoKeyOf(f: AppFile): ProfileKey {
  return detectProfileKey({ ...f, content_kind_override: null, animation_override: null });
}

/**
 * Préréglage (id ou null = global) que le fichier aurait après application du brouillon.
 * Mêmes règles que `assignContentKind` / `assignFilePreset` :
 *  · « Forcer préréglage » gagne (fichier éligible) ;
 *  · « Forcer type » rejoue les règles automatiques, sauf si le préréglage a été choisi à la main ;
 *  · fichier non éligible → inchangé.
 */
export function previewPresetId(f: AppFile, pending: PendingConfig, deps: PreviewDeps): string | null {
  const current = f.preset_id ?? null;
  if (pending.presetOverride !== undefined) {
    return deps.canSetPreset(f) ? pending.presetOverride : current;
  }
  if (pending.typeOverride !== undefined && deps.canSetType(f)) {
    if (f.preset_id && !f.preset_auto) return current; // choix manuel : jamais touché
    const key = pending.typeOverride === "auto" ? autoKeyOf(f) : pending.typeOverride;
    return deps.autoPresetFor(f.streams, key);
  }
  return current;
}

/** Récapitulatif agrégé « résultat du brouillon » (aperçu avant application). */
export function applyPendingToRecap(
  files: readonly AppFile[],
  pending: PendingConfig,
  deps: PreviewDeps,
): RecapAggregateRow[] {
  // Paramètres propres au fichier : gardés, sauf si le brouillon impose un préréglage (qui les efface).
  const keepsOwn = (f: AppFile) => !!f.encode_settings && !(pending.presetOverride !== undefined && deps.canSetPreset(f));
  return aggregateEncodingRecap(files.map((f) => (keepsOwn(f) ? deps.recapOf(f) : deps.recapFor(previewPresetId(f, pending, deps)))));
}

// ── États ────────────────────────────────────────────────────────────────────

/** Fichier dont le récapitulatif existe : analysé (sinon pas encore de préréglage attribué). */
export function isAnalysed(f: AppFile): boolean {
  return f.status !== "pending" && f.status !== "analysing";
}

export interface LockedSummary {
  encoding: number;
  queued: number;
  done: number;
  total: number;
}

/** Fichiers dont le préréglage ne peut plus changer (en cours, en file, terminés). */
export function lockedSummary(files: readonly AppFile[]): LockedSummary {
  const s: LockedSummary = { encoding: 0, queued: 0, done: 0, total: 0 };
  for (const f of files) {
    if (f.status === "encoding") s.encoding++;
    else if (f.status === "queued") s.queued++;
    else if (f.status === "done") s.done++;
    else continue;
    s.total++;
  }
  return s;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** « 2 fichiers en cours d'encodage, 1 terminé — non modifiables en multi » ; vide si aucun. */
export function lockedText(s: LockedSummary): string {
  const parts: string[] = [];
  if (s.encoding) parts.push(plural(s.encoding, "fichier en cours d'encodage", "fichiers en cours d'encodage"));
  if (s.queued) parts.push(plural(s.queued, "fichier en file d'attente", "fichiers en file d'attente"));
  if (s.done) parts.push(plural(s.done, "fichier terminé", "fichiers terminés"));
  return parts.length ? `${parts.join(", ")} — non modifiable${s.total > 1 ? "s" : ""} en multi` : "";
}

// ── Langues à conserver (C4b) ────────────────────────────────────────────────

export type LangKind = "audio" | "subtitle";

type OverrideMap = Record<string, Record<number, string> | undefined>;

/** Ce que le modèle lit dans l'état de l'application (store `files`) : sélections explicites + corrections UND. */
export interface LangsContext {
  selAudio: ReadonlyMap<string, ReadonlySet<string>>;
  selSubs: ReadonlyMap<string, ReadonlySet<string>>;
  audioOverrides: OverrideMap;
  subOverrides: OverrideMap;
  /**
   * Langues imposées par une règle de pistes au fichier (null = aucune règle pour ce type). Absent = pas de règles.
   * Elles passent après la sélection explicite et ne retiennent que les langues présentes dans le fichier.
   */
  ruleLangs?: (f: AppFile, kind: LangKind) => readonly string[] | null;
}

/** Piste sans langue : « und » ou vide (les lectures tolèrent « » ≡ « und »). */
export function isUndLang(language: string | undefined | null): boolean {
  return !language || language.toLowerCase() === "und";
}

const selOf = (ctx: LangsContext, kind: LangKind) => (kind === "audio" ? ctx.selAudio : ctx.selSubs);

/** Langues PRÉSENTES dans le fichier (corrections UND prises en compte, sous-titres externes inclus). */
function presentLangs(f: AppFile, kind: LangKind, ctx: LangsContext): string[] {
  return effectiveLangs(f, kind, ctx.audioOverrides, ctx.subOverrides);
}

/**
 * Langues conservées d'un fichier. Priorité : sélection explicite (`fileSel*`, éventuellement vide),
 * sinon langues de la règle de pistes (parmi celles présentes), sinon langues effectives du fichier.
 */
export function fileLangs(f: AppFile, kind: LangKind, ctx: LangsContext): { codes: string[]; explicit: boolean } {
  const explicit = selOf(ctx, kind).get(f.path);
  if (explicit) return { codes: [...explicit], explicit: true };
  const present = presentLangs(f, kind, ctx);
  const rule = ctx.ruleLangs?.(f, kind);
  return { codes: rule && !keepsAllLangs(rule) ? present.filter((c) => rule.includes(c)) : present, explicit: false };
}

function hasTracks(f: AppFile, kind: LangKind): boolean {
  return f.streams.some((s) => s.codec_type === kind) || (kind === "subtitle" && (f.external_subs?.length ?? 0) > 0);
}

export interface LangsAggregate {
  /** Union des langues conservées : fréquence décroissante (fichiers), puis alphabétique. */
  codes: string[];
  count: number;
  /** Fichiers concernés : au moins une langue conservée. */
  fileCount: number;
  /** Fichiers concernés par chaque langue (la langue apparaît dans leur sélection effective). */
  perCode: { code: string; files: number }[];
  /** Aucune langue ET au moins une sélection explicitement vide. */
  emptySelection: boolean;
  /** Fichiers sans aucune piste de ce type (et sans sélection explicite). */
  tracklessCount: number;
}

const byFrequency = (a: { code: string; n: number }, b: { code: string; n: number }) =>
  b.n - a.n || a.code.localeCompare(b.code);

function aggregateLangs(files: readonly AppFile[], kind: LangKind, ctx: LangsContext): LangsAggregate {
  const freq = new Map<string, number>();
  let fileCount = 0;
  let explicitEmpty = false;
  let trackless = 0;
  for (const f of files) {
    const { codes, explicit } = fileLangs(f, kind, ctx);
    const uniq = new Set(codes);
    if (uniq.size > 0) fileCount++;
    else if (explicit) explicitEmpty = true;
    if (!explicit && !hasTracks(f, kind)) trackless++;
    for (const c of uniq) freq.set(c, (freq.get(c) ?? 0) + 1);
  }
  const perCode = [...freq]
    .map(([code, n]) => ({ code, n }))
    .sort(byFrequency)
    .map(({ code, n }) => ({ code, files: n }));
  const codes = perCode.map((p) => p.code);
  return {
    codes, count: codes.length, fileCount, perCode,
    emptySelection: codes.length === 0 && explicitEmpty,
    tracklessCount: trackless,
  };
}

export const aggregateAudioLangs = (files: readonly AppFile[], ctx: LangsContext) => aggregateLangs(files, "audio", ctx);
export const aggregateSubLangs = (files: readonly AppFile[], ctx: LangsContext) => aggregateLangs(files, "subtitle", ctx);

export interface AvailableLang {
  code: string;
  /** Nombre de fichiers où la langue est présente. */
  frequency: number;
}

/** Langues proposées en mode Forcer : présentes dans la sélection ∪ déjà conservées ; fréquence décroissante puis alphabétique. */
function availableLangs(files: readonly AppFile[], kind: LangKind, ctx: LangsContext): AvailableLang[] {
  const freq = new Map<string, number>();
  for (const f of files) {
    for (const c of new Set(presentLangs(f, kind, ctx))) freq.set(c, (freq.get(c) ?? 0) + 1);
    for (const c of fileLangs(f, kind, ctx).codes) if (!freq.has(c)) freq.set(c, 0);
  }
  return [...freq]
    .map(([code, n]) => ({ code, n }))
    .sort(byFrequency)
    .map(({ code, n }) => ({ code, frequency: n }));
}

export const availableAudioLangs = (files: readonly AppFile[], ctx: LangsContext) => availableLangs(files, "audio", ctx);
export const availableSubLangs = (files: readonly AppFile[], ctx: LangsContext) => availableLangs(files, "subtitle", ctx);

/** Pistes sans langue du type donné, hors celles déjà corrigées une à une (mono). */
function countUnd(files: readonly AppFile[], kind: LangKind, overrides: OverrideMap): number {
  let n = 0;
  for (const f of files) {
    for (const s of f.streams) {
      if (s.codec_type === kind && isUndLang(s.language) && !overrides[f.path]?.[s.index]) n++;
    }
  }
  return n;
}
export const countUndAudio = (files: readonly AppFile[], audioOverrides: OverrideMap = {}) => countUnd(files, "audio", audioOverrides);
export const countUndSubs = (files: readonly AppFile[], subOverrides: OverrideMap = {}) => countUnd(files, "subtitle", subOverrides);

// ── Affichage des langues ────────────────────────────────────────────────────

/** Au-delà de ce nombre de chips, on n'en montre que `COLLAPSED_SHOWN` (+ « + N autres »). */
export const COLLAPSE_ABOVE = 8;
export const COLLAPSED_SHOWN = 6;

/** Chips visibles : tout, ou les 6 premières (les actives restent toujours visibles). */
export function visibleLangs<T extends { code: string }>(
  list: readonly T[],
  active: ReadonlySet<string>,
  expanded: boolean,
): { shown: T[]; hidden: number } {
  if (expanded || list.length <= COLLAPSE_ABOVE) return { shown: [...list], hidden: 0 };
  const shown = list.filter((x, i) => i < COLLAPSED_SHOWN || active.has(x.code));
  return { shown, hidden: list.length - shown.length };
}

const nLangues = (n: number) => `${n} langue${n > 1 ? "s" : ""}`;
const nFichiers = (n: number) => `${n} fichier${n > 1 ? "s" : ""}`;

function codesText(codes: readonly string[]): { list: string; title?: string } {
  if (codes.length <= MAX_SHOWN_DISTINCT) return { list: codes.join(", ") };
  return { list: `${codes.slice(0, MAX_SHOWN_DISTINCT).join(", ")}…`, title: codes.join(", ") };
}

/** Résumé du mode Conserver : « fre, eng (2 langues, 3 fichiers) » ; `muted` = message d'absence (text-subtext). */
export function langsSummary(agg: LangsAggregate, noTrackText: string): { text: string; title?: string; muted: boolean } {
  if (agg.codes.length === 0) return { text: agg.emptySelection ? "Aucune sélection" : noTrackText, muted: true };
  const { list, title } = codesText(agg.codes);
  return { text: `${list} (${nLangues(agg.count)}, ${nFichiers(agg.fileCount)})`, title, muted: false };
}

/** Résumé du mode Forcer : « fre, eng (2 langues) ». */
export function forcedLangsText(codes: readonly string[]): { text: string; title?: string } {
  if (codes.length === 0) return { text: "Aucune langue" };
  const { list, title } = codesText(codes);
  return { text: `${list} (${nLangues(codes.length)})`, title };
}

/** « 3 pistes audio sans langue seront assignées à Français (FRE) » (compteur affiché sous le select UND). */
export function undCounterText(kind: LangKind, n: number, langLabel: string): string {
  const what = kind === "audio" ? `piste${n > 1 ? "s" : ""} audio` : `sous-titre${n > 1 ? "s" : ""}`;
  return `${n} ${what} sans langue ${n > 1 ? "seront assignées" : "sera assignée"} à ${langLabel}`;
}

export interface LangsPair {
  audio: LangsAggregate;
  subs: LangsAggregate;
}

/**
 * Ajoute au récap agrégé les lignes « Langues audio » / « Langues sous-titres » : valeurs actuelles en Conserver,
 * ce qui sera appliqué en Forcer (+ rappel UND). Le récap existant (« Audio » = codec) n'est pas modifié.
 */
export function applyLangsPending(
  recap: readonly RecapAggregateRow[],
  current: LangsPair,
  pending: PendingConfig,
  und: { audio: number; subs: number } = { audio: 0, subs: 0 },
  langLabel: (code: string) => string = (c) => c,
): RecapAggregateRow[] {
  const row = (label: string, agg: LangsAggregate, forced: string[] | undefined, undLang: string | null | undefined, undN: number, noTrack: string): RecapAggregateRow => {
    if (forced === undefined) {
      const s = langsSummary(agg, noTrack);
      return { label, values: agg.codes, isDistinct: agg.count > 1, text: s.text, title: s.title };
    }
    const f = forcedLangsText(forced);
    const extra = undLang && undN > 0 ? ` · ${undCounterText(label.endsWith("audio") ? "audio" : "subtitle", undN, langLabel(undLang))}` : "";
    return { label, values: forced, isDistinct: forced.length > 1, text: f.text + extra, title: f.title };
  };
  return [
    ...recap,
    row("Langues audio", current.audio, pending.langsOverride?.audio, pending.undAudioLang, und.audio, "Aucune piste audio"),
    row("Langues sous-titres", current.subs, pending.langsOverride?.subs, pending.undSubsLang, und.subs, "Aucun sous-titre"),
  ];
}
