// presetOutcome.ts — ce qu'un préréglage DONNE, d'après l'historique de l'utilisateur (bibliothèque et récap des
// préréglages). Logique pure : lit les lignes de `encoded_files` (stats.encodedFiles), aucune écriture.
//
// Un préréglage correspond aux fichiers encodés avec exactement les mêmes réglages vidéo : codec, CQ, preset NVENC et
// mode (même clé que les statistiques, `settingsKey`) ; en mode copie, tous les fichiers copiés. Les lignes anciennes
// (sans réglages enregistrés) sont ignorées. La taille suit la MÊME formule que l'estimation de la file
// (services/disk_space.rs) : moyenne des ratios bornés à [0,05 ; 1,5], pondérée par la taille source, pour que la
// bibliothèque et la file affichent des chiffres cohérents. La vitesse est une médiane (un fichier atypique ne la fausse pas).

import type { EncodePreset } from "#lib/stores/types";
import { settingsKey, speedX, type EncodedFileRow } from "#lib/stores/files/encodedFiles";
import { frNum } from "#lib/utils";

/** Fenêtre d'historique : même valeur que `HISTORY_FILES` côté Rust (estimation de taille de la file). */
export const HISTORY_FILES = 100;

export interface PresetOutcome {
  /** Fichiers retenus : les plus récents encodés avec ces réglages, au plus `HISTORY_FILES`. */
  files: number;
  /** Variation de taille moyenne (pondérée par la taille source), en % (négatif = plus petit : « −52 % »). */
  gainPct: number;
  /** Vitesse médiane en multiple du temps réel (`null` si aucune durée connue). */
  speed: number | null;
  /** Score de qualité moyen, s'il a été mesuré (métrique la plus fréquente). */
  quality: { metric: "vmaf" | "ssim"; score: number; files: number } | null;
}

/** Clé de réglages d'un préréglage, au format de `settingsKey` (historique). */
export function presetSettingsKey(p: Pick<EncodePreset, "videoMode" | "videoCodec" | "crf" | "preset">): string {
  if (p.videoMode === "copy") return "copy";
  return `encode|${p.videoCodec === "h264" ? "h264" : "hevc"}|${p.crf}|${(p.preset ?? "p5").toLowerCase()}`;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Résultat d'un préréglage, ou `null` s'il n'a encore servi à aucun encodage enregistré. */
export function presetOutcome(
  p: Pick<EncodePreset, "videoMode" | "videoCodec" | "crf" | "preset">,
  rows: readonly EncodedFileRow[],
): PresetOutcome | null {
  const key = presetSettingsKey(p);
  // Les HISTORY_FILES encodages les plus récents, comme l'estimation de la file (services/disk_space.rs).
  const mine = rows
    .filter((r) => r.original_mb > 0 && r.encoded_mb > 0 && settingsKey({ ...r, preset: r.preset.toLowerCase() }) === key)
    .sort((a, b) => b.encoded_at.localeCompare(a.encoded_at))
    .slice(0, HISTORY_FILES);
  if (mine.length === 0) return null;

  // Bornes du ratio : mêmes valeurs que MIN_RATIO / MAX_RATIO côté Rust.
  const totalMb = mine.reduce((s, r) => s + r.original_mb, 0);
  const ratio = mine.reduce((s, r) => s + Math.min(1.5, Math.max(0.05, r.encoded_mb / r.original_mb)) * r.original_mb, 0) / totalMb;
  const speeds = mine.map(speedX).filter((x): x is number => x !== null && Number.isFinite(x));

  const scored = mine.filter((r) => (r.quality_metric === "vmaf" || r.quality_metric === "ssim") && typeof r.quality_score === "number");
  const vmaf = scored.filter((r) => r.quality_metric === "vmaf");
  const ssim = scored.filter((r) => r.quality_metric === "ssim");
  const pick = vmaf.length >= ssim.length ? vmaf : ssim;
  const quality = pick.length > 0
    ? { metric: pick[0].quality_metric as "vmaf" | "ssim", score: pick.reduce((s, r) => s + (r.quality_score as number), 0) / pick.length, files: pick.length }
    : null;

  return { files: mine.length, gainPct: (ratio - 1) * 100, speed: median(speeds), quality };
}

/** « −52 % », « +3 % », « 0 % » (arrondi à l'unité). */
function gainText(gainPct: number): string {
  const v = Math.round(gainPct);
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)} %`;
}

/** « VMAF 95 » / « SSIM 0,982 ». */
export function qualityText(q: NonNullable<PresetOutcome["quality"]>): string {
  return q.metric === "vmaf" ? `VMAF ${frNum(q.score, 0)}` : `SSIM ${frNum(q.score, 3)}`;
}

/** Ligne de résultat courte : « ≈ −52 % · 6× · VMAF 95 · 120 fichiers ». */
export function outcomeLine(o: PresetOutcome): string {
  const parts = [`≈ ${gainText(o.gainPct)}`];
  if (o.speed !== null) parts.push(`${frNum(o.speed, o.speed >= 10 ? 0 : 1).replace(/,0$/, "")}×`);
  if (o.quality) parts.push(qualityText(o.quality));
  parts.push(`${o.files} fichier${o.files > 1 ? "s" : ""}`);
  return parts.join(" · ");
}

/** Infobulle : ce que mesure chaque chiffre. */
export function outcomeTitle(o: PresetOutcome): string {
  const lines = [
    o.files >= HISTORY_FILES
      ? `Sur les ${o.files} derniers fichiers encodés avec ces réglages vidéo (codec, CQ, preset NVENC) :`
      : `Sur ${o.files} fichier${o.files > 1 ? "s" : ""} de votre historique encodé${o.files > 1 ? "s" : ""} avec ces réglages vidéo (codec, CQ, preset NVENC) :`,
    `· taille de sortie : ${gainText(o.gainPct)} par rapport à la source (moyenne pondérée par la taille)`,
  ];
  if (o.speed !== null) lines.push(`· vitesse : ${frNum(o.speed, 1)}× le temps réel (médiane)`);
  if (o.quality) lines.push(`· qualité : ${qualityText(o.quality)} en moyenne (${o.quality.files} fichier${o.quality.files > 1 ? "s" : ""} mesuré${o.quality.files > 1 ? "s" : ""})`);
  return lines.join("\n");
}

/** Préréglage sans historique. */
export const NO_OUTCOME = "Pas encore d'encodage avec ces réglages";
