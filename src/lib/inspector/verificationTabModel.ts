// verificationTabModel.ts — phrases de l'onglet Vérification : le verdict, les points à vérifier, les trois valeurs du résultat et le
// tri d'une saison. Logique pure : statuts et valeurs viennent du rapport (Rust), rien n'est recalculé ici.

import { durText } from "#lib/encoding/renderModel";
import { formatQualityScoreExact, formatQualityShort } from "#lib/stores/encoding/qualityMetric";
import { countChecks, sortBySeverity, verifyHeadline } from "#lib/stores/encoding/verify";
import type { AppFile, FileResult, VerifyCheck, VerifyCheckId, VerifyReport } from "#lib/stores/types";
import { formatSize } from "#lib/utils";

const PROBLEMS: Record<VerifyCheckId, string> = {
  probe: "Fichier illisible",
  duration: "Durée différente",
  video_tracks: "Pistes vidéo différentes",
  audio_tracks: "Pistes audio différentes",
  subtitle_tracks: "Sous-titres différents",
  video_codec: "Codec vidéo inattendu",
  video_pixfmt: "Format des couleurs différent",
  video_resolution: "Résolution différente",
  video_fps: "Images par seconde différentes",
  hdr: "Métadonnées HDR à vérifier",
  dolby_vision: "Dolby Vision à vérifier",
  video_bitrate: "Débit vidéo inhabituel",
  audio_languages: "Langues audio différentes",
  sub_languages: "Langues des sous-titres différentes",
  audio_default: "Audio par défaut à vérifier",
  sub_default: "Sous-titres par défaut à vérifier",
  track_titles: "Titres des pistes à vérifier",
  title: "Titre du fichier à vérifier",
  chapters: "Chapitres différents",
  av_sync: "Son décalé",
  audio_levels: "Volume du son à vérifier",
  quality: "Qualité trop basse",
};

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export const problemTitle = (c: Pick<VerifyCheck, "id">): string => PROBLEMS[c.id] ?? c.id;

/** « VMAF 84,1, attendu ≥ 90 » ; à défaut de valeurs, l'explication du rapport. */
export function problemText(c: Pick<VerifyCheck, "expected" | "actual" | "message">): string {
  if (!c.actual) return c.message;
  return c.expected ? `${c.actual}, attendu ${c.expected}` : c.actual;
}

/** Contrôles en défaut, échecs d'abord. */
export function problems(report: VerifyReport): VerifyCheck[] {
  return [...report.checks.filter((c) => c.status === "failed"), ...report.checks.filter((c) => c.status === "warning")];
}

export function verdict(report: VerifyReport): { title: string; note: string } {
  const n = countChecks(report), bad = n.failed + n.warning, all = bad + n.ok;
  return {
    title: bad ? plural(bad, "point à vérifier", "points à vérifier") : "Tout est conforme",
    note: `${plural(n.ok, "contrôle réussi", "contrôles réussis")} sur ${all}`,
  };
}

/** Lecture du score, repères usuels VMAF / SSIM. */
export function qualityWord(metric: string, score: number): string {
  const steps = metric === "vmaf" ? [95, 90, 80] : [0.99, 0.98, 0.95];
  return score >= steps[0] ? "Excellent" : score >= steps[1] ? "Très bon" : score >= steps[2] ? "Correct" : "Faible";
}

export interface Fact { value: string; label: string; warn?: boolean; title?: string }

const fr = (s: string) => s.replace(".", ",");

/** Taille finale, qualité (si elle a été mesurée) et durée d'encodage. */
export function resultFacts(r: FileResult, mediaSecs: number): Fact[] {
  const out: Fact[] = [];
  const pct = r.original_mb > 0 ? Math.round((1 - r.encoded_mb / r.original_mb) * 100) : null;
  out.push({
    value: formatSize(r.encoded_mb),
    label: pct === null ? "Taille finale" : pct > 0 ? `${pct} % de moins` : pct < 0 ? `${-pct} % de plus` : "Même taille",
    warn: (!!r.size_guard && !r.size_guard.video_kept) || (pct !== null && pct < 0),
    title: `Avant : ${formatSize(r.original_mb)}`,
  });
  if (r.quality_metric && r.quality_score !== undefined) {
    const q = r.verify?.checks.find((c) => c.id === "quality");
    out.push({
      value: fr(formatQualityShort(r.quality_metric, r.quality_score)),
      label: qualityWord(r.quality_metric, r.quality_score),
      warn: !!q && q.status !== "ok",
      title: `${formatQualityScoreExact(r.quality_metric, r.quality_score)}, fichier final comparé à l'original`,
    });
  }
  if (r.encode_secs > 0) {
    out.push({
      value: durText(r.encode_secs), label: "Durée d'encodage",
      title: mediaSecs > 0 ? `${fr((mediaSecs / r.encode_secs).toFixed(1))} fois la vitesse de lecture` : undefined,
    });
  }
  return out;
}

export interface BatchLine { path: string; name: string; text: string; failed: boolean }
export interface VerifyBatch {
  title: string;
  note: string;
  /** Fichiers à vérifier, les plus graves d'abord. */
  bad: BatchLine[];
  good: BatchLine[];
  none: BatchLine[];
}

/** « S01E07 » quand tous les fichiers sont de la même œuvre, sinon le nom du fichier. */
function names(files: readonly AppFile[]): (f: AppFile) => string {
  const works = new Set(files.map((f) => f.cleaned?.title ?? ""));
  const eps = new Set(files.map((f) => f.cleaned?.season_episode ?? ""));
  const short = works.size === 1 && eps.size === files.length && !eps.has("");
  return (f) => (short ? f.cleaned!.season_episode : f.filename);
}

export function verifyBatch(files: readonly AppFile[]): VerifyBatch {
  const name = names(files);
  const line = (f: AppFile): BatchLine => {
    const v = f.result?.verify;
    const first = v ? problems(v)[0] : undefined;
    const text = !v ? "Sans rapport" : first ? `${verifyHeadline(v)} : ${problemTitle(first).charAt(0).toLowerCase()}${problemTitle(first).slice(1)}, ${problemText(first)}` : "Tout est conforme";
    return { path: f.path, name: name(f), text, failed: v?.status === "failed" };
  };
  const reported = sortBySeverity(files.filter((f) => !!f.result?.verify));
  const bad = reported.filter((f) => f.result!.verify!.status !== "ok").map(line);
  const good = reported.filter((f) => f.result!.verify!.status === "ok").map(line);
  const none = files.filter((f) => !f.result?.verify).map(line);
  return {
    title: bad.length > 0 ? `${plural(bad.length, "fichier", "fichiers")} à vérifier sur ${files.length}` : none.length > 0 ? "Rien à signaler" : "Tout est conforme",
    note: [plural(good.length, "conforme", "conformes"), none.length > 0 && `${none.length} sans rapport`].filter(Boolean).join(", "),
    bad, good, none,
  };
}
