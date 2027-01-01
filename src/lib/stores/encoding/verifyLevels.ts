// verifyLevels.ts — niveaux de la vérification après l'encodage (purs, sans store ni Tauri) : Aucune, Essentielle,
// Complète, et Personnalisée quand les critères ne suivent aucun niveau prêt.
// Un niveau n'est qu'une lecture des réglages existants (`verifyEnabled` + `verifyCheckOverrides`) : rien de plus n'est
// envoyé à Rust.
import type {
  QualityMetric, SizeGuardMode, SourceAction, VerifyCheckId, VerifyCheckOverride, VerifyCheckOverrides,
} from "../types";
import { withCheckOverride } from "./verify";

export type VerifySeverity = "failed" | "warning";
export type VerifyLevelId = "none" | "essential" | "complete" | "custom";

export interface VerifyRow {
  label: string;
  /** Explication courte, affichée sous le nom. */
  desc: string;
  /** Détail technique, en infobulle. */
  detail: string;
  severity: VerifySeverity;
  /** Critères Rust pilotés par cette ligne. */
  ids: readonly VerifyCheckId[];
  /** Ligne non réglable : elle suit ces critères (ignorée avec eux). */
  follows?: readonly VerifyCheckId[];
  /** Suivi au niveau « Essentielle ». */
  essential?: boolean;
}
export interface VerifyRowGroup { title: string; rows: readonly VerifyRow[] }

/** Ce que la vérification contrôle, par thème (miroir de `services::verify`), en deux colonnes. */
export const VERIFY_COLUMNS: readonly (readonly VerifyRowGroup[])[] = [
  [
    { title: "Fichier", rows: [
      { label: "Lecture", desc: "Le fichier s'ouvre sans erreur", detail: "ffprobe lit le fichier sans erreur", severity: "failed", ids: ["probe"], essential: true },
      { label: "Durée", desc: "Proche de celle de l'original", detail: "Écart accepté : voir « Écart de durée accepté »", severity: "failed", ids: ["duration"], essential: true },
    ] },
    { title: "Vidéo", rows: [
      { label: "Codec et profil", desc: "Ceux du préréglage, ou de l'original en copie", detail: "HEVC Main 10 ou H.264 High selon le codec choisi en encodage ; codec de l'original en copie", severity: "failed", ids: ["video_codec"] },
      { label: "Format des couleurs", desc: "4:2:0, 10 bits en H.265, 8 bits en H.264", detail: "Espace pixel, contrôlé en encodage seulement", severity: "failed", ids: ["video_pixfmt"] },
      { label: "Résolution et images/s", desc: "Identiques à l'original", detail: "Largeur, hauteur et images par seconde", severity: "failed", ids: ["video_resolution", "video_fps"] },
      { label: "HDR", desc: "Couleurs HDR conservées", detail: "Primaires, transfert et espace colorimétrique conservés (original HDR)", severity: "failed", ids: ["hdr"] },
      { label: "Dolby Vision", desc: "Données présentes si vous les gardez", detail: "Données RPU présentes si « préserver DV » est activé", severity: "warning", ids: ["dolby_vision"] },
      { label: "Débit", desc: "Ni très bas ni très haut pour la qualité choisie", detail: "Comparé au CQ choisi, en encodage seulement", severity: "warning", ids: ["video_bitrate"] },
    ] },
  ],
  [
    { title: "Pistes audio et sous-titres", rows: [
      { label: "Nombre de pistes", desc: "Aucune ne manque", detail: "Une piste en trop donne un avertissement", severity: "failed", ids: ["video_tracks", "audio_tracks", "subtitle_tracks"], essential: true },
      { label: "Langues", desc: "Celles demandées", detail: "Un ordre différent donne un avertissement", severity: "failed", ids: ["audio_languages", "sub_languages"] },
      { label: "Piste par défaut", desc: "Celle demandée", detail: "Audio et sous-titres. En MP4 : avertissement seulement", severity: "failed", ids: ["audio_default", "sub_default"] },
      { label: "Piste forcée", desc: "Suit « Piste par défaut »", detail: "Contrôlée uniquement si vous l'avez imposée à la main", severity: "warning", ids: [], follows: ["audio_default", "sub_default"] },
      { label: "Synchronisation du son", desc: "Le son commence et finit avec l'image", detail: "Départ décalé de plus de 100 ms ou durée très différente : avertissement ; plus de 500 ms ou de 2 % : échec", severity: "failed", ids: ["av_sync"], essential: true },
      { label: "Volume du son", desc: "Si « Volume du son » est activé", detail: "Piste entièrement muette ou écrêtée", severity: "warning", ids: ["audio_levels"], essential: true },
    ] },
    { title: "Titres et chapitres", rows: [
      { label: "Titres des pistes audio", desc: "Selon le mode choisi", detail: "Garder, effacer ou normaliser. En MP4, contrôlés seulement s'ils doivent être effacés", severity: "warning", ids: ["track_titles"] },
      { label: "Titre du fichier", desc: "Selon le mode choisi", detail: "Conforme au mode choisi", severity: "warning", ids: ["title"] },
      { label: "Chapitres", desc: "Supprimés si demandé", detail: "Contrôlés seulement s'ils doivent être supprimés", severity: "warning", ids: ["chapters"] },
    ] },
  ],
];

export const VERIFY_ROWS: readonly VerifyRow[] = VERIFY_COLUMNS.flat().flatMap((g) => g.rows);

/** Réglages du niveau « Essentielle » : tout ce qui n'est pas essentiel est ignoré. */
export const ESSENTIAL_OVERRIDES: VerifyCheckOverrides = withCheckOverride(
  {}, VERIFY_ROWS.filter((r) => !r.essential).flatMap((r) => r.ids), "off",
);

/** Sévérité effective d'une ligne : le réglage s'il existe (le premier critère fait foi), sinon celle d'origine. */
export function rowLevel(r: VerifyRow, overrides: VerifyCheckOverrides): VerifyCheckOverride {
  if (r.follows) return r.follows.every((id) => overrides[id] === "off") ? "off" : r.severity;
  return (r.ids[0] && overrides[r.ids[0]]) || r.severity;
}

function sameOverrides(a: VerifyCheckOverrides, b: VerifyCheckOverrides): boolean {
  const ka = Object.keys(a) as VerifyCheckId[];
  return ka.length === Object.keys(b).length && ka.every((id) => a[id] === b[id]);
}

/** Niveau prêt que suivent ces critères, ou « custom ». Ne dit rien de l'activation. */
export function matchVerifyLevel(overrides: VerifyCheckOverrides): "essential" | "complete" | "custom" {
  if (sameOverrides(overrides, {})) return "complete";
  return sameOverrides(overrides, ESSENTIAL_OVERRIDES) ? "essential" : "custom";
}

export function verifyLevelOf(enabled: boolean, overrides: VerifyCheckOverrides): VerifyLevelId {
  return enabled ? matchVerifyLevel(overrides) : "none";
}

export interface VerifyRowCounts { tracked: number; ignored: number; changed: number }

export function countVerifyRows(overrides: VerifyCheckOverrides): VerifyRowCounts {
  const ignored = VERIFY_ROWS.filter((r) => rowLevel(r, overrides) === "off").length;
  const changed = VERIFY_ROWS.filter((r) => r.ids.length > 0 && rowLevel(r, overrides) !== r.severity).length;
  return { tracked: VERIFY_ROWS.length - ignored, ignored, changed };
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/** « 16 suivis, 1 ignoré » */
export function verifyCountsLabel(overrides: VerifyCheckOverrides): string {
  const c = countVerifyRows(overrides);
  return plural(c.tracked, "suivi") + (c.ignored ? `, ${plural(c.ignored, "ignoré")}` : "");
}

export interface VerifyCard { id: VerifyLevelId; label: string; description: string; detail: string; checked: boolean }

/** Cartes du choix ; « Personnalisée » seulement si des critères personnalisés existent (en cours ou mis de côté). */
export function verifyCards(enabled: boolean, overrides: VerifyCheckOverrides, saved: VerifyCheckOverrides | null): VerifyCard[] {
  const level = verifyLevelOf(enabled, overrides);
  const custom = matchVerifyLevel(overrides) === "custom" ? overrides : saved;
  const cards: Omit<VerifyCard, "checked">[] = [
    { id: "none", label: "Aucune", description: "Le fichier encodé n'est pas relu.", detail: "L'original n'est jamais touché" },
    { id: "essential", label: "Essentielle", description: "Repère un fichier abîmé ou incomplet.", detail: "Lecture, durée, pistes, synchronisation du son" },
    { id: "complete", label: "Complète", description: "Compare aussi l'image, les langues et les titres.", detail: `Les ${VERIFY_ROWS.length} critères` },
  ];
  if (custom) {
    const { changed } = countVerifyRows(custom);
    cards.push({
      id: "custom", label: "Personnalisée", description: "Vos critères, gardés même si vous essayez un autre choix.",
      detail: verifyCountsLabel(custom) + (changed ? `, ${plural(changed, "réglage")} ${changed > 1 ? "changés" : "changé"}` : ""),
    });
  }
  return cards.map((c) => ({ ...c, checked: c.id === level }));
}

export interface VerifyHeadlineInput {
  level: VerifyLevelId;
  quality: QualityMetric;
  audioCheck: boolean;
  sizeGuard: SizeGuardMode;
  sourceAction: SourceAction;
  moveDir: string;
}

const LEVEL_WORD: Record<Exclude<VerifyLevelId, "none">, string> = { essential: "essentielle", complete: "complète", custom: "personnalisée" };

/** Le haut de page : ce qui est vérifié, et le sort de l'original. */
export function verifyHeadlineOf(i: VerifyHeadlineInput): { title: string; detail: string } {
  const extras = [i.quality !== "none" && "score de qualité", i.audioCheck && "volume du son"].filter(Boolean).join(" et ");
  if (i.level === "none") {
    return { title: extras ? `Seulement : ${extras}` : "Les encodages ne sont pas vérifiés", detail: "L'original est toujours conservé" };
  }
  return {
    title: `Vérification ${LEVEL_WORD[i.level]} après chaque encodage${extras ? `, avec ${extras}` : ""}`,
    detail: i.sourceAction === "trash" ? "L'original part à la Corbeille si tout va bien"
      : i.sourceAction === "move" ? `L'original est déplacé dans « ${i.moveDir} » si tout va bien` : "L'original est toujours conservé",
  };
}

/** « Ce qui se passera » dans les trois cas possibles. */
export function verifyOutcomesOf(i: VerifyHeadlineInput): { good: string; problem: string; heavier: string } {
  const none = i.level === "none";
  return {
    good: none ? "Non vérifié, l'original est conservé"
      : i.sourceAction === "trash" ? "L'original part à la Corbeille"
      : i.sourceAction === "move" ? `L'original est déplacé dans « ${i.moveDir} »` : "Les deux fichiers sont gardés",
    problem: none ? "Seul un encodage en échec ou interrompu est signalé" : "Signalé dans la file et la synthèse, l'original est conservé",
    heavier: i.sizeGuard === "discard" ? "Supprimé, l'original est intact"
      : i.sizeGuard === "keep" ? "Remplacé par une copie de la vidéo d'origine"
      : i.sizeGuard === "warn" ? "Gardé et signalé" : "Gardé, sans rien signaler",
  };
}

/** Mise en garde quand l'original part à la corbeille alors que des critères sont ignorés ; `null` sinon. */
export function verifyTrashCaution(level: VerifyLevelId, overrides: VerifyCheckOverrides, action: SourceAction): string | null {
  if (action !== "trash" || level === "none") return null;
  if (level === "essential") return "« Complète » est plus prudent avant de toucher aux originaux.";
  return countVerifyRows(overrides).ignored > 0 ? "Un critère ignoré n'empêche pas l'original de partir à la corbeille." : null;
}
