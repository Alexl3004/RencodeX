// resetModel.ts — logique pure de la réinitialisation (sections, regroupement).
// Aucune dépendance Svelte / Tauri → testable seul (cf. tests/resetModel.test.ts).

/** Parties de l'application que l'on peut remettre à zéro séparément. */
export type ResetSectionId =
  | "naming_encoding" | "encode_presets" | "audio_presets"
  | "shortcuts" | "appearance" | "workspace"
  | "sources" | "providers" | "tech_tags" | "groups"
  | "discord" | "interface" | "paths" | "opensubtitles";

/** Identifiant interne : n'existe que pour la remise à zéro totale (efface le token Discord). */
export const DISCORD_TOKEN_ID = "discord_token";
/** Idem : efface clé API, identifiant et mot de passe OpenSubtitles (jamais proposé dans « une partie », jamais importé). */
export const OPENSUBTITLES_SECRETS_ID = "opensubtitles_secrets";

export interface ResetSectionDef {
  id: ResetSectionId;
  label: string;
  /** Ce qui est effacé, en une phrase. */
  desc: string;
  /** Coché par défaut dans le panneau « une partie ». */
  defaultChecked: boolean;
  /** Avertissement affiché sous la ligne. */
  hint?: string;
}

/** Ordre d'affichage. */
export const RESET_SECTIONS: readonly ResetSectionDef[] = [
  { id: "appearance",      label: "Thème & apparence",
    desc: "Thème, couleurs, polices, échelle, densité, notifications, animations et thèmes personnalisés.", defaultChecked: false },
  { id: "shortcuts",       label: "Raccourcis clavier",
    desc: "Tous les raccourcis modifiés reviennent à leur valeur d'origine.", defaultChecked: false },
  { id: "workspace",       label: "Extraction & espace de travail",
    desc: "Options d'extraction, tri de la liste, barre latérale.", defaultChecked: false },
  { id: "naming_encoding", label: "Réglages d'encodage, nommage & langues",
    desc: "CQ, préréglage, audio, sous-titres, format de nommage, ordre des langues, modèles de nom, règles automatiques.", defaultChecked: false },
  { id: "encode_presets",  label: "Préréglages d'encodage",
    desc: "Supprime ceux que vous avez créés, restaure les intégrés (masqués ou modifiés) et le préréglage par défaut.", defaultChecked: false },
  { id: "audio_presets",   label: "Préréglages audio",
    desc: "Supprime les préréglages audio que vous avez créés.", defaultChecked: false },
  { id: "sources",         label: "Sources vidéo",
    desc: "Supprime les sources ajoutées, réactive les intégrées et retire les alias.", defaultChecked: false },
  { id: "providers",       label: "Plateformes",
    desc: "Supprime les plateformes ajoutées et réactive les intégrés.", defaultChecked: false },
  { id: "tech_tags",       label: "Tags techniques",
    desc: "Supprime les tags ajoutés et réactive les intégrés.", defaultChecked: false },
  { id: "groups",          label: "Groupes de release",
    desc: "Supprime les groupes ajoutés.", defaultChecked: false },
  { id: "discord",         label: "Discord (hors token)",
    desc: "Salons, notifications, champs, utilisateurs autorisés. Le token est conservé.", defaultChecked: false },
  { id: "opensubtitles",   label: "OpenSubtitles (hors identifiants)",
    desc: "Activation et langues préférées. La clé API, l'identifiant et le mot de passe sont conservés.", defaultChecked: false },
  { id: "interface",       label: "Disposition de l'interface",
    desc: "Navigation verticale / horizontale.", defaultChecked: false },
  { id: "paths",           label: "Chemins locaux",
    desc: "FFmpeg, dossiers de sortie, chemin d'extraction personnalisé.", defaultChecked: false,
    hint: "Le chemin FFmpeg revient à C:\\Outil\\ffmpeg\\bin\\ffmpeg.exe : à reconfigurer si FFmpeg est installé ailleurs." },
];

const BACKEND: ReadonlySet<string> = new Set([
  "paths", "discord", "interface", "groups", "tech_tags", "providers", "sources", "opensubtitles", DISCORD_TOKEN_ID, OPENSUBTITLES_SECRETS_ID,
]);

/** Sections dont la valeur d'usine est appliquée par le backend (`reset_config`). */
export const isBackendResetSection = (id: string): boolean => BACKEND.has(id);

/** Toutes les parties, dans l'ordre d'affichage. */
export const ALL_RESET_IDS: readonly ResetSectionId[] = RESET_SECTIONS.map((s) => s.id);

/** Remise à zéro totale : toutes les parties + le token Discord. */
export function fullResetIds(): string[] {
  return [...ALL_RESET_IDS, DISCORD_TOKEN_ID, OPENSUBTITLES_SECRETS_ID];
}

/** Sépare une sélection en sections backend / interface, sans doublon et sans id inconnu. */
export function splitResetSelection(ids: readonly string[]): { backend: string[]; frontend: ResetSectionId[] } {
  const known = new Set<string>([...ALL_RESET_IDS, DISCORD_TOKEN_ID, OPENSUBTITLES_SECRETS_ID]);
  const seen = new Set<string>();
  const backend: string[] = [];
  const frontend: ResetSectionId[] = [];
  for (const id of ids) {
    if (!known.has(id) || seen.has(id)) continue;
    seen.add(id);
    if (isBackendResetSection(id)) backend.push(id);
    else frontend.push(id as ResetSectionId);
  }
  return { backend, frontend };
}
