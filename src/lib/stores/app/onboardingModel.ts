// ─────────────────────────────────────────────────────────────────────────────
// onboardingModel.ts — logique pure de l'assistant de premier lancement (testable).
//
// Aucune dépendance Svelte / Tauri : le store `onboarding.svelte.ts` s'appuie dessus pour les étapes (cinq ou six selon
// le type de vidéos), l'état de la carte graphique, les langues et le résumé final.
// ─────────────────────────────────────────────────────────────────────────────

import { ALL_LANGS, keepsAllLangs } from "../encoding/allLangs";
import type { ContainerFormat, MediaKind } from "../types";
import { matchTemplatePreset } from "./namingMenuModel";

// ─── Étapes ──────────────────────────────────────────────────────────────────

export type OnboardingStepId = "pc" | "videos" | "preset" | "languages" | "appearance" | "done";

export const STEP_LABELS: Readonly<Record<OnboardingStepId, string>> = {
  pc: "Votre PC",
  videos: "Vos vidéos",
  preset: "Qualité",
  languages: "Langues",
  appearance: "Apparence",
  done: "C'est prêt",
};

const ALL_STEPS: readonly OnboardingStepId[] = ["pc", "videos", "preset", "languages", "appearance", "done"];

/** Ce que l'on veut alléger ; `current` = garder le nom et le format déjà réglés (assistant rouvert). */
export type VideoKind = "library" | "personal" | "current";

/** Des vidéos personnelles gardent toutes leurs pistes : l'étape Langues n'a rien à demander. */
export function stepsFor(kind: VideoKind): OnboardingStepId[] {
  return ALL_STEPS.filter((s) => s !== "languages" || kind !== "personal");
}

/** Étape voisine (`+1` / `-1`), bornée ; une étape absente du parcours retombe sur celle qui la précède. */
export function neighbour(steps: readonly OnboardingStepId[], from: OnboardingStepId, delta: -1 | 1): OnboardingStepId {
  const known = steps.indexOf(from);
  if (known >= 0) return steps[Math.min(steps.length - 1, Math.max(0, known + delta))];
  const before = steps.filter((s) => ALL_STEPS.indexOf(s) < ALL_STEPS.indexOf(from)).length;
  return steps[Math.min(steps.length - 1, Math.max(0, delta > 0 ? before : before - 1))];
}

/** La plus avancée de deux étapes (étapes déjà vues : on peut y revenir d'un clic). */
export const furthest = (a: OnboardingStepId, b: OnboardingStepId): OnboardingStepId =>
  ALL_STEPS.indexOf(b) > ALL_STEPS.indexOf(a) ? b : a;
export const isReached = (step: OnboardingStepId, reached: OnboardingStepId): boolean =>
  ALL_STEPS.indexOf(step) <= ALL_STEPS.indexOf(reached);

/**
 * Quitté avant la fin, à la première ouverture : réglages à garder. Seulement ceux des étapes déjà vues ; les autres
 * restent ceux d'origine. Des vidéos personnelles n'ont pas d'étape Langues : leur choix (tout garder) vient du type.
 */
export function keptChoices(reached: OnboardingStepId, kind: VideoKind): { videos: boolean; preset: boolean; langs: boolean; look: boolean } {
  const videos = isReached("videos", reached);
  return {
    videos,
    preset: isReached("preset", reached),
    langs: isReached("languages", reached) || (videos && kind === "personal"),
    look: isReached("appearance", reached),
  };
}

// ─── Vos vidéos ──────────────────────────────────────────────────────────────

/** Nom et format qui découlent du type de vidéos. */
export const KIND_SETTINGS: Readonly<Record<Exclude<VideoKind, "current">, { templateId: string; container: ContainerFormat }>> = {
  library: { templateId: "full", container: "mkv" },
  personal: { templateId: "original", container: "mp4" },
};

export const KIND_LABELS: Readonly<Record<VideoKind, string>> = {
  library: "Films, séries, animés",
  personal: "Vidéos personnelles",
  current: "Réglages actuels gardés",
};

/** Type de vidéos que décrivent les réglages en place ; `current` = ni l'un ni l'autre, à ne pas écraser. */
export function detectKind(
  templates: Readonly<Record<MediaKind, string>>,
  container: ContainerFormat,
  audio: readonly string[],
  subs: readonly string[],
): VideoKind {
  const id = matchTemplatePreset(templates)?.id;
  if (id === KIND_SETTINGS.library.templateId && container === KIND_SETTINGS.library.container) return "library";
  if (id === KIND_SETTINGS.personal.templateId && container === KIND_SETTINGS.personal.container && keepsAllLangs(audio) && keepsAllLangs(subs)) return "personal";
  return "current";
}

// ─── Carte graphique ─────────────────────────────────────────────────────────

export interface GpuCodecState { ok: boolean | null; cause: string | null }
export interface GpuInput { ffmpegReady: boolean; encoding: boolean; testing: boolean; hevc: GpuCodecState; h264: GpuCodecState }
export interface GpuView {
  status: "waiting" | "testing" | "ok" | "warn";
  title: string;
  detail: string;
  /** L'encodage est impossible (et non limité à un format) : expliquer quoi faire. */
  blocked: boolean;
}

/** `ok: null` + cause = le test lui-même n'a pas pu se faire. */
export function gpuView(g: GpuInput): GpuView {
  const waiting = (detail: string): GpuView => ({ status: "waiting", title: "Carte graphique", detail, blocked: false });
  if (!g.ffmpegReady) return waiting("Testée toute seule après l'installation, en deux secondes.");
  if (g.testing) return { status: "testing", title: "Test de la carte graphique…", detail: "Deux secondes environ.", blocked: false };
  if (g.hevc.ok && g.h264.ok) return { status: "ok", title: "Carte graphique compatible", detail: "Encodage H.265 et H.264 disponible.", blocked: false };
  if (g.hevc.ok) return { status: "ok", title: "Carte graphique compatible", detail: "Encodage H.265 disponible.", blocked: false };
  if (g.h264.ok) {
    return { status: "warn", title: "Encodage H.265 indisponible", detail: "Votre carte encode en H.264 seulement : choisissez ce format dans Encodage › Préréglages.", blocked: false };
  }
  const cause = g.hevc.cause ?? g.h264.cause;
  if (cause === null) return waiting(g.encoding ? "Un encodage est en cours : le test attendra." : "Pas encore testée.");
  if (g.hevc.ok === null) return { status: "warn", title: "La carte graphique n'a pas pu être testée", detail: cause, blocked: false };
  return { status: "warn", title: "La carte graphique ne répond pas", detail: cause, blocked: true };
}

// ─── Dossier ─────────────────────────────────────────────────────────────────

/** Nom court d'un dossier : « Téléchargements » pour celui de Windows, sinon le dernier élément du chemin. */
export function folderTitle(path: string, downloads: string | null): string {
  const norm = (p: string) => p.replace(/[\\/]+$/, "").toLowerCase();
  if (downloads && norm(path) === norm(downloads)) return "Téléchargements";
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
}

// ─── Textes d'aide ───────────────────────────────────────────────────────────

/** Descriptions sans jargon des préréglages intégrés (les autres gardent leur description). */
export const PRESET_HINTS: Readonly<Record<string, { tagline: string; recommended?: boolean }>> = {
  balanced:    { tagline: "Le bon compromis entre qualité, taille du fichier et vitesse.", recommended: true },
  fast:        { tagline: "Le plus rapide ; fichiers légers, image un peu moins fine." },
  quality:     { tagline: "Image plus soignée, mais plus lent." },
  archive:     { tagline: "Qualité maximale pour conserver vos films ; très lent." },
  compatible:  { tagline: "Télé, téléphone, envoi à un proche : lu presque partout ; fichiers plus gros." },
  remux:       { tagline: "Aucun réencodage : change seulement le conteneur et le nom. Instantané, sans perte." },
  remux_audio: { tagline: "Image conservée telle quelle, son converti en AAC (très compatible)." },
};

export function presetTagline(id: string, fallback: string): string {
  return PRESET_HINTS[id]?.tagline ?? fallback;
}

/** Préréglages montrés d'emblée, dans cet ordre ; les autres (copie, préréglages créés) sont sous « Autres préréglages ». */
export const MAIN_PRESET_IDS: readonly string[] = ["fast", "balanced", "quality", "archive", "compatible"];

export function isRecommendedPreset(id: string): boolean {
  return PRESET_HINTS[id]?.recommended === true;
}

// ─── Langues ─────────────────────────────────────────────────────────────────

/** Langues proposées à l'étape « Langues » (codes ISO 639-2 utilisés par l'app). */
export const ONBOARDING_LANGS = ["fre", "eng", "jpn", "kor", "ger", "spa", "ita", "por", "rus", "chi"] as const;

export const DEFAULT_AUDIO_LANGS: readonly string[] = ["fre", "eng", "jpn"];
export const DEFAULT_SUB_LANGS: readonly string[] = ["fre"];

export type LangMode = "mine" | "all";

/** Listes à montrer et mode à cocher d'après les réglages en place. Une langue hors des dix proposées est gardée. */
export function readLangs(audio: readonly string[], subs: readonly string[]): { mode: LangMode; audio: string[]; subs: string[] } {
  const all = keepsAllLangs(audio) && keepsAllLangs(subs);
  return all
    ? { mode: "all", audio: [...DEFAULT_AUDIO_LANGS], subs: [...DEFAULT_SUB_LANGS] }
    : { mode: "mine", audio: [...new Set(audio)], subs: [...new Set(subs)] };
}

/** Listes à enregistrer. Aucune voix choisie : l'app les garde toutes, autant l'écrire (une liste vide n'est pas relue). */
export function langsToSave(kind: VideoKind, mode: LangMode, audio: readonly string[], subs: readonly string[]): { audio: string[]; subs: string[] } {
  if (kind === "personal" || mode === "all") return { audio: [ALL_LANGS], subs: [ALL_LANGS] };
  return { audio: audio.length ? [...audio] : [ALL_LANGS], subs: [...subs] };
}

/** Ajoute ou retire `code` ; choisir une langue précise remplace « Toutes les langues ». */
export function toggleLang(list: readonly string[], code: string): string[] {
  return list.includes(code) ? list.filter((c) => c !== code) : [...list.filter((c) => c !== ALL_LANGS), code];
}

/** Ce qui arrive aux vidéos sans langue de la liste, selon les listes et le réglage des sous-titres. */
export function langsNote(audio: readonly string[], subs: readonly string[], keepUnmatchedSubs: boolean): string {
  const voices = audio.length === 0 ? "Sans langue choisie, toutes les voix sont gardées." : null;
  const texts = subs.length === 0 ? "Sans langue choisie, aucun sous-titre n'est gardé."
    : !keepUnmatchedSubs ? "Si une vidéo n'a aucun sous-titre dans ces langues, tous ses sous-titres sont retirés (réglage strict)." : null;
  if (!voices && !texts) return "Si une vidéo n'a aucune de ces langues, toutes ses pistes sont gardées.";
  return [voices ?? "Si une vidéo n'a aucune de ces voix, elles sont toutes gardées.", texts ?? "De même pour les sous-titres."].join(" ");
}

// ─── Résumé ──────────────────────────────────────────────────────────────────

export interface OnboardingSummaryInput {
  kind: VideoKind;
  container: ContainerFormat;
  /** Format imposé par le préréglage choisi (« Compatible partout » : MP4). */
  presetContainer?: ContainerFormat;
  outputDir: string;
  presetLabel: string | null;
  langMode: LangMode;
  audioLangs: readonly string[];
  subLangs: readonly string[];
  themeLabel: string;
  modeLabel: string;
}

export interface SummaryRow {
  /** Étape où la ligne se modifie. */
  step: OnboardingStepId;
  label: string;
  value: string;
}

export function summarize(s: OnboardingSummaryInput, nameOf: (code: string) => string = (c) => c): SummaryRow[] {
  const names = (l: readonly string[], empty: string) => (keepsAllLangs(l) ? "toutes" : l.map((c) => nameOf(c).toLowerCase()).join(", ") || empty);
  const container = s.presetContainer ?? (s.kind === "current" ? s.container : KIND_SETTINGS[s.kind].container);
  const rows: SummaryRow[] = [
    { step: "videos", label: "Vos vidéos", value: `${KIND_LABELS[s.kind]} · ${container.toUpperCase()}` },
    { step: "videos", label: "Dossier", value: s.outputDir || "—" },
    { step: "preset", label: "Qualité", value: s.presetLabel ?? "Équilibré" },
  ];
  if (s.kind !== "personal") {
    rows.push({
      step: "languages", label: "Langues",
      value: s.langMode === "all" ? "Tout garder" : `Voix : ${names(s.audioLangs, "toutes")} · Sous-titres : ${names(s.subLangs, "aucun")}`,
    });
  }
  rows.push({ step: "appearance", label: "Apparence", value: `${s.themeLabel} · ${s.modeLabel}` });
  return rows;
}

// ─── Autres réglages (non configurés dans l'assistant) ───────────────────────

export interface OtherSetting {
  key: string;
  label: string;
  /** Chemin dans l'interface (onglet › sous-menu). */
  where: string;
  desc: string;
}

export interface OtherSettingGroup {
  title: string;
  items: OtherSetting[];
}

/** Récapitulatif des réglages disponibles après l'assistant, regroupés par onglet. */
export const OTHER_SETTINGS: readonly OtherSettingGroup[] = [
  {
    title: "Nommage",
    items: [
      { key: "template",   label: "Nom",         where: "Nommage › Nom de sortie",      desc: "Nom d'origine, nom propre ou complet, et réglage de chaque bloc pour les films, séries et animés." },
      { key: "format",     label: "Écritures",   where: "Nommage › Nom de sortie",      desc: "Casse, séparateur, format saison/épisode, année, sources web et DCP, nom de votre team." },
      { key: "exclusions", label: "Exclusions",  where: "Nommage › Mots exclus", desc: "Mots et tags à retirer du nom source (plateformes, sources, tags techniques)." },
      { key: "lang-tags",  label: "Tags de langue", where: "Nommage › Langues", desc: "Règles, alias et régions (VFF / VFQ) pour le tag de langue." },
      { key: "preview",    label: "Aperçu",      where: "Nommage › Banc d'essai",     desc: "Résultat du nommage sur vos fichiers avant encodage." },
    ],
  },
  {
    title: "Encodage",
    items: [
      { key: "verify",     label: "Vérification", where: "Encodage › Vérification des encodages", desc: "Contrôle de chaque fichier terminé, et sort du fichier d'origine." },
      { key: "audio",      label: "Audio",       where: "Encodage › Règles audio",       desc: "Règles par codec source (copie / AAC, AC3, Opus) et débit." },
      { key: "presets",    label: "Préréglages perso", where: "Encodage › Bibliothèque des préréglages", desc: "Vidéo (CQ, preset NVENC, AQ, multipass, mode copie, Dolby Vision), conteneur MKV / MP4 ; créer, dupliquer, comparer et masquer des préréglages." },
      { key: "tracks",     label: "Pistes & sous-titres", where: "Encodage › Bibliothèque des préréglages (éditeur)", desc: "Langues conservées, piste audio et sous-titres par défaut, règles par codec (copie / SRT, ASS, mov_text) et extraction." },
    ],
  },
  {
    title: "Paramètres",
    items: [
      { key: "appearance", label: "Apparence",     where: "Paramètres › Apparence et Animations", desc: "Thèmes perso, zoom, densité, taille du texte, polices ; animations à part." },
      { key: "notifications", label: "Notifications", where: "Paramètres › Notifications et Windows", desc: "Synthèse de fin de lot et alertes sur les sources déjà en HEVC / AV1." },
      { key: "paths",      label: "Chemins",       where: "Encodage › Sortie",                  desc: "Dossiers de sortie récents et par défaut." },
      { key: "shortcuts",  label: "Raccourcis",    where: "Paramètres › Raccourcis",    desc: "Tous les raccourcis clavier sont modifiables." },
      { key: "discord",    label: "Discord",       where: "Paramètres › Bot Discord",       desc: "Notifications riches et bot de commandes (jeton chiffré)." },
      { key: "transfer",   label: "Transfert",     where: "Paramètres › Sauvegardes et réinitialisation",     desc: "Sauvegarde, export et import de la configuration." },
    ],
  },
] as const;
