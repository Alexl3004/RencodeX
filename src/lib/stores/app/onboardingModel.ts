// ─────────────────────────────────────────────────────────────────────────────
// onboardingModel.ts — logique pure de l'assistant de premier lancement (testable).
//
// Aucune dépendance Svelte / Tauri : le store `onboarding.svelte.ts` s'appuie dessus pour la
// liste des étapes, la navigation, la sélection de langues et le récapitulatif final.
// ─────────────────────────────────────────────────────────────────────────────

export type OnboardingStepId =
  | "welcome"
  | "ffmpeg"
  | "output"
  | "preset"
  | "languages"
  | "appearance"
  | "done";

export interface OnboardingStepDef {
  id: OnboardingStepId;
  label: string;
  /** Étape facultative : l'utilisateur peut avancer sans rien changer. */
  optional: boolean;
  /** Phrase courte, en langage courant, affichée sous la barre d'étapes. */
  hint: string;
}

export const ONBOARDING_STEP_DEFS: readonly OnboardingStepDef[] = [
  { id: "welcome",    label: "Bienvenue",         optional: true,  hint: "Un tour rapide, rien à régler ici." },
  { id: "ffmpeg",     label: "Outil d'encodage",  optional: false, hint: "Nécessaire pour que l'application fonctionne." },
  { id: "output",     label: "Dossier de sortie", optional: true,  hint: "Facultatif : le dossier Téléchargements convient très bien." },
  { id: "preset",     label: "Qualité",           optional: true,  hint: "Facultatif : « Équilibré » est un bon choix pour débuter." },
  { id: "languages",  label: "Langues",           optional: true,  hint: "Facultatif : les valeurs proposées conviennent à la plupart des cas." },
  { id: "appearance", label: "Apparence",         optional: true,  hint: "Facultatif : uniquement une question de goût." },
  { id: "done",       label: "Terminé",           optional: true,  hint: "Vérifiez, puis c'est parti." },
] as const;

export const ONBOARDING_STEP_COUNT = ONBOARDING_STEP_DEFS.length;

/** Borne un index d'étape dans [0, nombre d'étapes − 1] (valeur non numérique → 0). */
export function clampStep(i: number): number {
  if (!Number.isFinite(i)) return 0;
  return Math.min(ONBOARDING_STEP_COUNT - 1, Math.max(0, Math.trunc(i)));
}

export function stepId(i: number): OnboardingStepId {
  return ONBOARDING_STEP_DEFS[clampStep(i)].id;
}

export function isLastStep(i: number): boolean {
  return clampStep(i) === ONBOARDING_STEP_COUNT - 1;
}

/** Progression 0‑100 (affichée dans la barre sous le titre). */
export function progressPercent(i: number): number {
  return Math.round((clampStep(i) / (ONBOARDING_STEP_COUNT - 1)) * 100);
}

// ─── Textes d'aide ───────────────────────────────────────────────────────────

/** Phrase de réassurance affichée sur les étapes facultatives. */
export const OPTIONAL_REASSURANCE =
  "Facultatif — les réglages recommandés conviennent à la plupart des gens. Vous pourrez tout changer plus tard.";

/** Descriptions sans jargon des préréglages intégrés (les autres gardent leur description). */
export const PRESET_HINTS: Readonly<Record<string, { tagline: string; recommended?: boolean }>> = {
  balanced:    { tagline: "Le bon compromis entre qualité, taille du fichier et vitesse.", recommended: true },
  fast:        { tagline: "Le plus rapide ; fichiers un peu plus gros ou moins fins." },
  quality:     { tagline: "Image plus soignée, mais plus lent." },
  archive:     { tagline: "Qualité maximale pour conserver vos films ; très lent." },
  remux:       { tagline: "Aucun réencodage : change seulement le conteneur et le nom. Instantané, sans perte." },
  remux_audio: { tagline: "Image conservée telle quelle, son converti en AAC (très compatible)." },
};

export function presetTagline(id: string, fallback: string): string {
  return PRESET_HINTS[id]?.tagline ?? fallback;
}

export function isRecommendedPreset(id: string): boolean {
  return PRESET_HINTS[id]?.recommended === true;
}

// ─── Langues ─────────────────────────────────────────────────────────────────

/** Langues proposées à l'étape « Langues » (codes ISO 639-2 utilisés par l'app). */
export const ONBOARDING_LANGS = ["fre", "eng", "jpn", "kor", "ger", "spa", "ita", "por", "rus", "chi"] as const;

export const DEFAULT_AUDIO_LANGS: readonly string[] = ["fre", "eng", "jpn"];
export const DEFAULT_SUB_LANGS: readonly string[] = ["fre"];

export interface LangPreset {
  id: string;
  label: string;
  desc: string;
  audio: readonly string[];
  subs: readonly string[];
}

/** Raccourcis en un clic pour l'étape « Langues ». */
export const LANG_PRESETS: readonly LangPreset[] = [
  { id: "fr",  label: "Français d'abord",  desc: "VF en priorité, puis anglais et japonais.",           audio: ["fre", "eng", "jpn"], subs: ["fre"] },
  { id: "vo",  label: "VO sous-titrée",    desc: "Version originale, avec sous-titres français.",       audio: ["jpn", "eng", "fre"], subs: ["fre", "eng"] },
  { id: "en",  label: "Anglais d'abord",   desc: "Anglais en priorité, puis français.",                 audio: ["eng", "fre"],        subs: ["eng", "fre"] },
] as const;

/** Identifiant du raccourci qui correspond exactement aux listes données (sinon `null`). */
export function matchLangPreset(audio: readonly string[], subs: readonly string[]): string | null {
  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);
  return LANG_PRESETS.find((p) => same(p.audio, audio) && same(p.subs, subs))?.id ?? null;
}

/** Ajoute ou retire `code` de la liste (l'ordre de sélection = l'ordre de priorité). */
export function toggleLang(list: readonly string[], code: string): string[] {
  return list.includes(code) ? list.filter((c) => c !== code) : [...list, code];
}

/** Déplace `code` d'un cran vers le haut (`-1`) ou vers le bas (`+1`) ; liste inchangée si impossible. */
export function moveLang(list: readonly string[], code: string, delta: -1 | 1): string[] {
  const from = list.indexOf(code);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return [...list];
  const out = [...list];
  [out[from], out[to]] = [out[to], out[from]];
  return out;
}

/** Ne garde que les codes connus, sans doublon, en conservant l'ordre. */
export function sanitizeLangs(list: readonly string[]): string[] {
  const known = new Set<string>(ONBOARDING_LANGS);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of list) {
    if (known.has(c) && !seen.has(c)) { seen.add(c); out.push(c); }
  }
  return out;
}

// ─── Récapitulatif ───────────────────────────────────────────────────────────

export interface OnboardingSummaryInput {
  ffmpegReady: boolean;
  ffmpegVersion?: string | null;
  outputDir: string;
  /** `true` si un dossier par défaut a été choisi (sinon : Téléchargements). */
  customOutputDir: boolean;
  presetLabel: string | null;
  audioLangs: readonly string[];
  subLangs: readonly string[];
  themeLabel: string;
  dark: boolean;
}

export interface SummaryRow {
  key: "ffmpeg" | "output" | "preset" | "languages" | "appearance";
  label: string;
  value: string;
  /** `warn` : à traiter (ex. FFmpeg manquant) ; `ok` : configuré ; `default` : valeur d'usine. */
  status: "ok" | "warn" | "default";
}

export function summarize(
  s: OnboardingSummaryInput,
  nameOf: (code: string) => string = (c) => c,
): SummaryRow[] {
  const langs = (l: readonly string[]) => (l.length ? l.map(nameOf).join(" › ") : "aucune");
  return [
    {
      key: "ffmpeg",
      label: "FFmpeg",
      value: s.ffmpegReady ? `Prêt${s.ffmpegVersion ? ` (v${s.ffmpegVersion})` : ""}` : "Non configuré",
      status: s.ffmpegReady ? "ok" : "warn",
    },
    {
      key: "output",
      label: "Dossier de sortie",
      value: s.outputDir || "—",
      status: s.customOutputDir ? "ok" : "default",
    },
    {
      key: "preset",
      label: "Préréglage",
      value: s.presetLabel ?? "Équilibré (défaut)",
      status: s.presetLabel ? "ok" : "default",
    },
    {
      key: "languages",
      label: "Langues",
      value: `Audio : ${langs(s.audioLangs)} · Sous-titres : ${langs(s.subLangs)}`,
      status: "ok",
    },
    {
      key: "appearance",
      label: "Apparence",
      value: `${s.themeLabel} · ${s.dark ? "sombre" : "clair"}`,
      status: "ok",
    },
  ];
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
      { key: "tags",       label: "Tags",        where: "Nommage › Tags",       desc: "14 tags du nom de sortie : ordre et activation." },
      { key: "template",   label: "Template",    where: "Nommage › Template",   desc: "Nom libre pour films, séries et animes, à la place des tags." },
      { key: "format",     label: "Format",      where: "Nommage › Format",     desc: "Casse, séparateur, format saison/épisode, année, source web." },
      { key: "group",      label: "Groupe",      where: "Nommage › Groupe",     desc: "Votre team et la liste des groupes de release reconnus." },
      { key: "exclusions", label: "Exclusions",  where: "Nommage › Exclusions", desc: "Mots et tags à retirer du nom source (providers, sources, tags techniques)." },
      { key: "lang-tags",  label: "Tags de langue", where: "Nommage › Langues", desc: "Règles, alias et régions (VFF / VFQ) pour le tag de langue." },
      { key: "preview",    label: "Aperçu",      where: "Nommage › Aperçu",     desc: "Résultat du nommage sur vos fichiers avant encodage." },
    ],
  },
  {
    title: "Encodage",
    items: [
      { key: "video",      label: "Vidéo",       where: "Encodage › Vidéo",       desc: "CQ, preset NVENC, AQ, multipass, mode copie, Dolby Vision." },
      { key: "audio",      label: "Audio",       where: "Encodage › Audio",       desc: "Règles par codec source (copie / AAC, AC3, Opus) et débit." },
      { key: "container",  label: "Conteneur",   where: "Encodage › Conteneur",   desc: "MKV ou MP4." },
      { key: "subs",       label: "Sous-titres", where: "Encodage › Sous-titres", desc: "Règles par codec (copie / SRT, ASS, mov_text) et extraction." },
      { key: "defaults",   label: "Pistes par défaut", where: "Encodage › Par défaut", desc: "Règles ordonnées pour la piste audio et la piste de sous-titres par défaut." },
      { key: "presets",    label: "Préréglages perso", where: "Encodage › Préréglages", desc: "Créer, dupliquer, comparer et masquer des préréglages." },
    ],
  },
  {
    title: "Paramètres",
    items: [
      { key: "interface",  label: "Interface",     where: "Paramètres › Interface",     desc: "Thèmes perso, zoom, densité, taille du texte, polices." },
      { key: "toasts",     label: "Notifications", where: "Paramètres › Notifications", desc: "Position, durée et style des bulles dans l'application." },
      { key: "paths",      label: "Chemins",       where: "Paramètres › Chemins",       desc: "Dossiers de sortie récents et par défaut." },
      { key: "shortcuts",  label: "Raccourcis",    where: "Paramètres › Raccourcis",    desc: "Tous les raccourcis clavier sont modifiables." },
      { key: "discord",    label: "Discord",       where: "Paramètres › Discord",       desc: "Notifications riches et bot de commandes (jeton chiffré)." },
      { key: "transfer",   label: "Transfert",     where: "Paramètres › Transfert",     desc: "Export / import de la configuration par section." },
    ],
  },
] as const;

/** Nombre total de réglages listés (pour l'affichage « N réglages à explorer »). */
export function otherSettingsCount(groups: readonly OtherSettingGroup[] = OTHER_SETTINGS): number {
  return groups.reduce((n, g) => n + g.items.length, 0);
}
