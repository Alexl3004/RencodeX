// startRecap.ts — récapitulatif UNIQUE affiché avant le lancement d'un lot (logique pure, sans Svelte ni Tauri).
//
// Il réunit ce qui était dispersé :
//   · le tableau « fichier → destination » du tri en bibliothèque (voir libraryReview.ts) ;
//   · les contrôles avant encodage (disque, collisions, HDR → H.264 : voir preflight.ts) ;
//   · l'estimation du lot (taille / durée : voir diskSpace.ts) ;
//   · le choix, FICHIER PAR FICHIER, du sort de la source une fois la sortie vérifiée OK.
//
// Choix du sort de la source : il écrase, pour CE lot seulement, le réglage global (Encodage › Vérification) et ne
// modifie aucun réglage enregistré. La règle de sûreté du backend reste intacte (`services::source_action::plan`) :
// la source n'est touchée que si la vérification est activée ET que son rapport est OK. Choisir « déplacer » ou
// « corbeille » pour un fichier dont la vérification est désactivée active donc la vérification pour ce fichier.

import { moveOutput } from "./outputPath";
import { crfEffect } from "./crfScale";
import type { EncodeJob, OutputExistsPolicy, QualityMetric, SizeGuardMode, SourceAction } from "../types";
import { SOURCE_ACTIONS } from "../types";
import { baseName, dirName, excludeUnchecked, type ReviewRow } from "./libraryReview";
import { CUSTOM_LABEL } from "./filePreset";
import { isImageSubtitle } from "#lib/inspector/playerTracks";
import { includedIndexes, outputAudioIndexes } from "./trackEdits";

// ─── Lignes ──────────────────────────────────────────────────────────────────

export interface StartRecapRow {
  /** Chemin de la SOURCE (clé stable, identique à `EncodeJob.input_path`). */
  key: string;
  sourceName: string;
  outputName: string;
  /** Dossier où le fichier encodé sera écrit. */
  outputDir: string;
  /** Taille de la source (Mo) ; 0 si inconnue. */
  sizeMb: number;
  /** Résumé de ce qui sera fait : « HEVC · CQ 19 · MKV », « Vidéo copiée · MKV ». */
  detail: string;
  /** Tri en bibliothèque : `null` = le tri ne concerne pas ce fichier. */
  library: ReviewRow | null;
  /** Pistes audio / sous-titres conservées par rapport à la source. */
  tracks: TrackSummary;
  /** Préréglage du fichier ; `null` = information indisponible. */
  preset: PresetInfo | null;
  /** Le tri peut être décoché ici (réglage « valider avant le lot »). Sinon : affichage seul. */
  libraryEditable: boolean;
  /** Sort de la source d'après le réglage global (valeur initiale du choix). */
  sourceAction: SourceAction;
  /** La vérification est déjà activée pour ce fichier. */
  verifyEnabled: boolean;
}

// ─── Pistes conservées ───────────────────────────────────────────────────────

export interface TrackSummary {
  audioKept: number;
  audioTotal: number;
  subKept: number;
  subTotal: number;
  /** Sous-titres externes (.srt / .ass) ajoutés à la sortie. */
  subExternal: number;
  /** Sous-titres image gardés (PGS, VobSub…) : impossibles à écrire en MP4. */
  subImage: number;
  /** Pistes retirées, une étiquette lisible chacune (« audio · eng · ac3 »). */
  dropped: string[];
}

type TrackJob = Pick<EncodeJob, "streams" | "audio_langs" | "sub_langs" | "audio_overrides" | "sub_overrides" | "track_edits" | "audio_order" | "sub_order" | "external_subs">;

/** Ce qui est gardé de la source : langues cochées, puis cases manuelles (`includedIndexes`), puis repli audio du backend. */
export function summarizeTracks(job: TrackJob): TrackSummary {
  const streams = job.streams ?? [];
  const edits = { edits: job.track_edits ?? {}, audio_order: job.audio_order ?? [], sub_order: job.sub_order ?? [] };
  // Repli du backend : aucune langue ne correspond → toutes les pistes audio sont gardées.
  const audio = outputAudioIndexes(streams, includedIndexes(streams, "audio", new Set(job.audio_langs ?? []), job.audio_overrides, edits), edits);
  const subs = includedIndexes(streams, "subtitle", new Set(job.sub_langs ?? []), job.sub_overrides, edits);
  const out: TrackSummary = { audioKept: 0, audioTotal: 0, subKept: 0, subTotal: 0, subExternal: job.external_subs?.length ?? 0, subImage: 0, dropped: [] };
  for (const st of streams) {
    const isAudio = st.codec_type === "audio";
    if (!isAudio && st.codec_type !== "subtitle") continue;
    const kept = (isAudio ? audio : subs).has(st.index);
    if (isAudio) { out.audioTotal++; if (kept) out.audioKept++; } else { out.subTotal++; if (kept) { out.subKept++; if (isImageSubtitle(st.codec_name)) out.subImage++; } }
    if (!kept) {
      const lang = (isAudio ? job.audio_overrides : job.sub_overrides)?.[st.index] ?? st.language;
      out.dropped.push([isAudio ? "audio" : "sous-titres", !lang || lang === "und" ? "langue inconnue" : lang, st.codec_name].filter(Boolean).join(" · "));
    }
  }
  return out;
}

/** Champs du job qui viennent des choix de pistes (inspecteur › Pistes, langues cochées, pistes externes). */
const TRACK_FIELDS = [
  "streams", "audio_langs", "sub_langs", "audio_overrides", "sub_overrides", "track_edits", "audio_order", "sub_order",
  "external_subs", "external_audios",
] as const satisfies readonly (keyof EncodeJob)[];

/**
 * Pistes modifiées PENDANT la revue : les jobs du lot ont été construits à son ouverture. Reprend, pour chaque job,
 * les champs de pistes du job « frais » de même source (construit avec l'état actuel) ; le reste du job (choix de la
 * revue : tri, sort de la source, vérification) n'est pas touché. Renvoie le nombre de jobs dont les pistes ont changé.
 */
export function refreshTrackFields(jobs: EncodeJob[], fresh: readonly EncodeJob[]): number {
  const byPath = new Map(fresh.map((j) => [j.input_path, j] as const));
  let changed = 0;
  for (const job of jobs) {
    const f = byPath.get(job.input_path);
    if (!f) continue;
    let diff = false;
    const target = job as unknown as Record<string, unknown>;
    const source = f as unknown as Record<string, unknown>;
    for (const k of TRACK_FIELDS) {
      if (JSON.stringify(target[k]) === JSON.stringify(source[k])) continue;
      diff = true;
      if (source[k] === undefined) delete target[k]; else target[k] = source[k];
    }
    if (diff) changed++;
  }
  return changed;
}

/** Champs du job qui viennent des réglages du fichier : préréglage ou paramètres propres, et rangement en bibliothèque. */
const ENCODE_FIELDS = [
  "crf", "preset", "video_mode", "video_codec", "stream_audio_rules", "audio_bitrate", "spatial_aq", "temporal_aq",
  "aq_strength", "multipass", "container", "preserve_dv", "default_sub_lang", "default_audio", "title_mode", "encoder_tag",
  "track_title_mode", "chapters_mode", "custom_chapters", "metadata_mode", "attachments_mode",
  "library_sort",
] as const satisfies readonly (keyof EncodeJob)[];

/** Empreinte des réglages d'un job, nom et dossier de sortie compris : change = contrôles et estimation à refaire. */
export function encodeKey(j: EncodeJob): string {
  return JSON.stringify([j.output_path, ...ENCODE_FIELDS.map((k) => j[k])]);
}

/**
 * Réglages modifiés PENDANT la revue (préréglage, paramètres, nom, destination) : même principe que `refreshTrackFields`.
 * Le chemin de sortie suit ; à appeler AVANT `applyStartDecision`, qui pose ensuite le dossier choisi. Renvoie le nombre de jobs changés.
 */
export function refreshEncodeFields(jobs: EncodeJob[], fresh: readonly EncodeJob[]): number {
  const byPath = new Map(fresh.map((j) => [j.input_path, j] as const));
  let changed = 0;
  for (const job of jobs) {
    const f = byPath.get(job.input_path);
    if (!f || encodeKey(job) === encodeKey(f)) continue;
    changed++;
    Object.assign(job, Object.fromEntries(ENCODE_FIELDS.map((k) => [k, f[k]])));
    job.output_path = f.output_path;
    job.cleaned_title = f.cleaned_title;
  }
  return changed;
}

/** « audio 2/3 · sous-titres 1/4 (+1 externe) » ; type absent de la source → omis. */
export function describeTracks(t: TrackSummary): string {
  const bits: string[] = [];
  if (t.audioTotal > 0) bits.push(`audio ${t.audioKept}/${t.audioTotal}`);
  if (t.subTotal > 0 || t.subExternal > 0) {
    let b = t.subTotal > 0 ? `sous-titres ${t.subKept}/${t.subTotal}` : "sous-titres";
    if (t.subExternal > 0) b += ` (+${t.subExternal} ${plural(t.subExternal, "externe")})`;
    bits.push(b);
  }
  return bits.join(" · ") || "aucune piste audio ni sous-titres";
}

/** Plus aucune piste audio alors que la source en a : presque toujours une erreur de réglage. */
export function lacksAudio(t: TrackSummary): boolean {
  return t.audioTotal > 0 && t.audioKept === 0;
}

/** Plus aucun sous-titre alors que la source en a, et aucun fichier externe ne les remplace. */
export function losesSubs(t: TrackSummary): boolean {
  return t.subTotal > 0 && t.subKept === 0 && t.subExternal === 0;
}

/** Des pistes sont retirées ET la source partira (si vérification OK) : la perte serait définitive. */
export function tracksAtRisk(row: Pick<StartRecapRow, "key" | "sourceAction" | "tracks">, choices: SourceChoices): boolean {
  return row.tracks.dropped.length > 0 && chosenAction(row, choices) !== "keep";
}

// ─── Préréglage ──────────────────────────────────────────────────────────────

export interface PresetInfo {
  /** Nom du préréglage, ou « Réglages globaux ». */
  label: string;
  /** Attribué par les règles automatiques, choisi à la main, ou aucun. */
  origin: "auto" | "manual" | "global";
  /** Préréglage que les règles automatiques donneraient aujourd'hui (`null` = aucun / règles désactivées). */
  expectedLabel: string | null;
  /** Les règles automatiques donneraient un autre préréglage que celui appliqué. */
  mismatch: boolean;
}

/**
 * Préréglage d'un fichier. `expectedId` = ce que l'attribution automatique donnerait maintenant (`null` si elle est
 * désactivée ou sans règle applicable) ; l'écart est signalé, jamais corrigé ici.
 */
export function describePreset(
  file: { preset_id?: string | null; preset_auto?: boolean; encode_settings?: unknown },
  expectedId: string | null,
  labelOf: (id: string) => string | undefined,
): PresetInfo {
  const id = file.preset_id ?? null;
  const expected = expectedId ?? null;
  // Paramètres propres au fichier : un choix délibéré, jamais un écart avec les règles.
  if (file.encode_settings) return { label: CUSTOM_LABEL, origin: "manual", expectedLabel: null, mismatch: false };
  return {
    label: id ? (labelOf(id) ?? "préréglage supprimé") : "Réglages globaux",
    origin: id ? (file.preset_auto ? "auto" : "manual") : "global",
    expectedLabel: expected ? (labelOf(expected) ?? null) : null,
    mismatch: expected !== null && expected !== id,
  };
}

const CODEC_LABEL: Record<string, string> = { hevc: "H.265", h264: "H.264", av1: "AV1" };

/** « Très haute qualité · H.265, CQ 19 · MKV » : l'effet d'abord, les valeurs ensuite ; en copie vidéo : « Vidéo copiée · MKV ». */
export function describeJob(j: Pick<EncodeJob, "video_mode" | "video_codec" | "crf" | "container">): string {
  const container = (j.container || "mkv").toUpperCase();
  if (j.video_mode === "copy") return `Vidéo copiée · ${container}`;
  const codec = CODEC_LABEL[(j.video_codec ?? "").toLowerCase()] ?? (j.video_codec || "").toUpperCase();
  return [crfEffect(j.crf, codec === "H.264" ? "h264" : "hevc"), [codec, `CQ ${j.crf}`].filter(Boolean).join(", "), container].join(" · ");
}

export function sanitizeJobSourceAction(v: unknown): SourceAction {
  return (SOURCE_ACTIONS as readonly unknown[]).includes(v) ? (v as SourceAction) : "keep";
}

/**
 * Lignes du récap. `library` : lignes du tri déjà calculées (clé = chemin source) ; `sizes` : taille des sources (Mo) ;
 * `editableLibrary` : clés dont la case « ranger » peut être décochée (jobs en réglage « avant le lot »).
 */
export function buildStartRows(
  jobs: readonly EncodeJob[],
  library: ReadonlyMap<string, ReviewRow>,
  sizes: ReadonlyMap<string, number>,
  editableLibrary: ReadonlySet<string>,
  presets: ReadonlyMap<string, PresetInfo> = new Map(),
): StartRecapRow[] {
  return jobs.map((j) => ({
    key: j.input_path,
    sourceName: baseName(j.input_path),
    outputName: baseName(j.output_path),
    outputDir: dirName(j.output_path),
    sizeMb: sizes.get(j.input_path) ?? 0,
    detail: describeJob(j),
    tracks: summarizeTracks(j),
    preset: presets.get(j.input_path) ?? null,
    library: library.get(j.input_path) ?? null,
    libraryEditable: editableLibrary.has(j.input_path),
    sourceAction: sanitizeJobSourceAction(j.source_action),
    verifyEnabled: !!j.verify_enabled,
  }));
}

// ─── Réglages du lot (puces d'en-tête) ───────────────────────────────────────

export interface BatchOption {
  id: "verify" | "quality" | "sizeGuard" | "exists" | "sourceDir";
  label: string;
  value: string;
  /** `warn` : réglage qui mérite un coup d'œil (écrasement, suppression de la sortie…). */
  tone?: "warn";
}

/** Valeur commune à tous les jobs, ou « variable » si elle diffère d'un fichier à l'autre. */
function uniform<T>(jobs: readonly EncodeJob[], pick: (j: EncodeJob) => T, label: (v: T) => string): string {
  if (jobs.length === 0) return "—";
  const first = pick(jobs[0]);
  return jobs.every((j) => pick(j) === first) ? label(first) : "variable";
}

const EXISTS_LABEL: Record<OutputExistsPolicy, string> = {
  skip: "Ignorer",
  overwrite: "Écraser la sortie",
  number: "Numéroter la sortie",
};
const SIZE_GUARD_LABEL: Record<string, string> = {
  keep: "Garder la vidéo d'origine",
  off: "Ne rien faire",
  warn: "Avertir",
  discard: "Supprimer la sortie",
};
const QUALITY_LABEL: Record<string, string> = { none: "Aucun", vmaf: "VMAF", ssim: "SSIM" };

/** Réglages qui s'appliqueront au lot, lus dans les jobs (donc fidèles à ce qui partira vraiment). */
export function describeBatchOptions(jobs: readonly EncodeJob[], policy: OutputExistsPolicy): BatchOption[] {
  const verify = uniform(jobs, (j) => !!j.verify_enabled, (v) => (v ? "Activée" : "Désactivée"));
  const quality = uniform(jobs, (j) => j.quality_metric ?? "none", (v) => QUALITY_LABEL[v] ?? v);
  const guard = uniform(jobs, (j) => j.size_guard_mode ?? "off", (v) => SIZE_GUARD_LABEL[v] ?? v);
  return [
    { id: "verify", label: "Vérification", value: verify },
    { id: "quality", label: "Score qualité", value: quality },
    { id: "sizeGuard", label: "Si la sortie est plus lourde", value: guard, tone: guard === "Supprimer la sortie" ? "warn" : undefined },
    { id: "exists", label: "Si la sortie existe", value: EXISTS_LABEL[policy] ?? policy, tone: policy === "overwrite" ? "warn" : undefined },
  ];
}

// ─── Choix du sort de la source ──────────────────────────────────────────────

export type SourceChoices = ReadonlyMap<string, SourceAction>;

/** Sort effectif d'un fichier : le choix fait dans le récap, sinon le réglage global. */
export function chosenAction(row: Pick<StartRecapRow, "key" | "sourceAction">, choices: SourceChoices): SourceAction {
  return choices.get(row.key) ?? row.sourceAction;
}

/**
 * Ce choix active-t-il la vérification pour un fichier qui n'en avait pas ? Seul un choix FAIT dans le récap
 * (même identique au réglage global) l'active : un fichier laissé tel quel garde le comportement des réglages.
 */
export function forcesVerification(row: Pick<StartRecapRow, "key" | "sourceAction" | "verifyEnabled">, choices: SourceChoices): boolean {
  return choices.has(row.key) && !row.verifyEnabled && chosenAction(row, choices) !== "keep";
}

/**
 * Le réglage global demande de déplacer / mettre à la corbeille, mais la vérification est désactivée et le choix n'a
 * pas été touché : le backend ne fera rien (la source n'est jamais touchée sur un fichier non contrôlé).
 */
export function isInert(row: Pick<StartRecapRow, "key" | "sourceAction" | "verifyEnabled">, choices: SourceChoices): boolean {
  return !row.verifyEnabled && chosenAction(row, choices) !== "keep" && !forcesVerification(row, choices);
}

export interface SourceCounts { keep: number; move: number; trash: number; forcedVerify: number; inert: number }

export function sourceCounts(rows: readonly StartRecapRow[], choices: SourceChoices): SourceCounts {
  const out: SourceCounts = { keep: 0, move: 0, trash: 0, forcedVerify: 0, inert: 0 };
  for (const r of rows) {
    out[chosenAction(r, choices)]++;
    if (forcesVerification(r, choices)) out.forcedVerify++;
    if (isInert(r, choices)) out.inert++;
  }
  return out;
}

/** Même sort pour tous les fichiers. */
export function allSame(rows: readonly StartRecapRow[], action: SourceAction): Map<string, SourceAction> {
  return new Map(rows.map((r) => [r.key, action]));
}

// ─── Décision finale ─────────────────────────────────────────────────────────

export interface StartDecision {
  /** Clés (source) dont le rangement en bibliothèque est conservé. */
  libraryKept: ReadonlySet<string>;
  /** Sort de la source choisi pour chaque fichier. */
  sources: SourceChoices;
  /** Ordre de la file (clés source) ; absent = ordre actuel. */
  order?: readonly string[];
  /** Fichiers retirés de CE lot (ils restent dans la liste, non encodés). */
  excluded?: ReadonlySet<string>;
  /** Réglages changés dans la revue (déjà enregistrés par l'interface) : reportés sur les jobs déjà construits. */
  settings?: BatchSettings;
  /** Notifications de CE lot (non enregistrées) ; absent = réglages enregistrés. */
  notify?: BatchNotifyChoice;
  /** Synthèse à la fin de CE lot ; absent = réglage enregistré. */
  summary?: boolean;
  /** Dossier de sortie choisi dans la revue pour tout CE lot ; absent = celui de chaque fichier. */
  outputDir?: string;
  /** Fichiers dont le dossier de sortie a été choisi sur leur ligne : `outputDir` ne les remplace pas. */
  ownOutput?: ReadonlySet<string>;
}

/** Réglages du lot modifiables dans la revue. Chaque champ absent laisse le job tel qu'il a été construit. */
export interface BatchSettings {
  verify?: boolean;
  quality?: QualityMetric;
  sizeGuard?: SizeGuardMode;
}

/** Notifications de fin pour un seul lot, transmises telles quelles à `start_encoding` (champ `notify`). */
export interface BatchNotifyChoice {
  /** Windows : `false` = silence pour ce lot ; `true` = notification de fin de lot même si le réglage est coupé. */
  native?: boolean;
  /** Discord : `false` = aucun message pour ce lot. */
  discord?: boolean;
}

export interface AppliedDecision {
  /** Fichiers exclus du tri en bibliothèque pour ce lot. */
  libraryExcluded: number;
  /** Fichiers dont le sort de la source diffère du réglage global. */
  sourceOverridden: number;
  /** Fichiers dont la vérification a été activée pour que la source puisse partir. */
  verifyForced: number;
  /** Fichiers retirés du lot. */
  batchExcluded: number;
  /** L'ordre de la file a changé. */
  reordered: boolean;
  /** Fichiers dont le dossier de sortie a été remplacé par celui choisi dans la revue. */
  outputDirChanged: number;
}

/**
 * Applique la décision aux jobs (mutation, comme `excludeUnchecked`) ; aucun réglage enregistré n'est touché.
 * Un sort choisi ici qui fait partir la source (déplacée / corbeille) active la vérification du fichier : sans
 * elle, le backend ne ferait rien.
 */
export function applyStartDecision(jobs: EncodeJob[], rows: readonly StartRecapRow[], d: StartDecision): AppliedDecision {
  const excluded = d.excluded ?? new Set<string>();
  // Un fichier retiré du lot ne reçoit aucun changement (tri, source, vérification) : il n'est pas encodé.
  const live = rows.filter((r) => !excluded.has(r.key));

  const libRows = live.flatMap((r) => (r.library && r.libraryEditable ? [r.library] : []));
  const libraryExcluded = excludeUnchecked(jobs, libRows, d.libraryKept);

  const byKey = new Map(jobs.map((j) => [j.input_path, j]));
  // Réglages changés dans la revue : d'abord, pour que la vérification forcée par le sort de la source passe après.
  const s = d.settings;
  if (s) {
    for (const r of live) {
      const job = byKey.get(r.key);
      if (!job) continue;
      if (s.verify !== undefined) job.verify_enabled = s.verify;
      if (s.quality !== undefined) job.quality_metric = s.quality;
      if (s.sizeGuard !== undefined) job.size_guard_mode = s.sizeGuard;
    }
  }
  // Dossier de sortie du lot : seul le dossier change (« (1) » suit, voir outputPath.ts).
  let outputDirChanged = 0;
  const dir = d.outputDir?.trim();
  if (dir) {
    for (const r of live) {
      const job = byKey.get(r.key);
      if (!job || d.ownOutput?.has(r.key)) continue;
      const next = moveOutput(job.input_path, job.output_path, dir);
      if (next !== job.output_path) { job.output_path = next; outputDirChanged++; }
    }
  }
  let sourceOverridden = 0;
  let verifyForced = 0;
  for (const r of live) {
    const job = byKey.get(r.key);
    const choice = d.sources.get(r.key);
    if (!job || !choice) continue;
    if (choice !== r.sourceAction) {
      job.source_action = choice;
      sourceOverridden++;
    }
    // Vérification changée dans la revue : c'est elle qui décide si le sort choisi doit encore l'activer.
    const eff = s?.verify !== undefined ? { ...r, verifyEnabled: s.verify } : r;
    if (forcesVerification(eff, d.sources)) {
      job.verify_enabled = true;
      verifyForced++;
    }
  }

  // File : ordre choisi (tri stable, clés inconnues en fin), puis retrait des fichiers exclus — en place.
  const before = jobs.map((j) => j.input_path);
  const pos = new Map((d.order ?? before).map((k, i) => [k, i]));
  const rank = (j: EncodeJob) => pos.get(j.input_path) ?? Number.MAX_SAFE_INTEGER;
  const ordered = [...jobs].sort((a, b) => rank(a) - rank(b)).filter((j) => !excluded.has(j.input_path));
  const batchExcluded = jobs.length - ordered.length;
  const keptBefore = before.filter((k) => !excluded.has(k));
  const reordered = ordered.some((j, i) => j.input_path !== keptBefore[i]);
  jobs.splice(0, jobs.length, ...ordered);

  return { libraryExcluded, sourceOverridden, verifyForced, batchExcluded, reordered, outputDirChanged };
}

// ─── Totaux d'en-tête ────────────────────────────────────────────────────────

export function totalSourceMb(rows: readonly StartRecapRow[]): number {
  return rows.reduce((s, r) => s + r.sizeMb, 0);
}

export function plural(n: number, one: string, many = one + "s"): string {
  return n > 1 ? many : one;
}
