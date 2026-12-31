// reviewView.ts — mise en forme de la revue avant encodage (affichage seul : rien n'est décidé ici).
//   · pistes en mots (« 1 audio · 1 sous-titre », « 1 sous-titre retiré ») ;
//   · colonnes communes à tout le lot, sorties du tableau et montrées une seule fois ;
//   · carte du lot (taille finale, gain), réglages résumés en une ligne ;
//   · chemin raccourci par la fin (« …\Série\S01 »), le chemin complet restant en infobulle.

import type { ReviewRow } from "#lib/stores/encoding/libraryReview";
import { plural, type StartRecapRow, type TrackSummary } from "#lib/stores/encoding/startRecap";
import type { LiveEncode } from "#lib/stores/encoding/startRecapUi.svelte";
import { splitMiddle } from "#lib/fileTable/middleTrim";
import { formatGain } from "#lib/fileTable/outputEstimate";
import type { SourceAction } from "#lib/stores/types";
import { fixOutputName } from "#lib/stores/files/outputNameCheck";
import { formatSize } from "#lib/utils";

export interface TrackLines {
  /** Pistes conservées : « 1 audio · 2 sous-titres (+1 externe) ». */
  kept: string;
  /** Pistes retirées : « 1 sous-titre retiré », « 2 audio retirés · 1 sous-titre retiré » ; `null` = aucune. */
  dropped: string | null;
}

export function trackLines(t: TrackSummary): TrackLines {
  const bits: string[] = [];
  if (t.audioTotal > 0) bits.push(`${t.audioKept} audio`);
  if (t.subTotal > 0) bits.push(`${t.subKept} ${plural(t.subKept, "sous-titre")}`);
  if (t.subExternal > 0) bits.push(`+${t.subExternal} ${plural(t.subExternal, "externe")}`);
  const audioOut = t.dropped.filter((d) => d.startsWith("audio")).length;
  const subOut = t.dropped.length - audioOut;
  const out: string[] = [];
  if (audioOut > 0) out.push(`${audioOut} audio ${plural(audioOut, "retiré")}`);
  if (subOut > 0) out.push(`${subOut} ${plural(subOut, "sous-titre")} ${plural(subOut, "retiré")}`);
  return { kept: bits.join(" · ") || "aucune piste", dropped: out.length > 0 ? out.join(" · ") : null };
}

/**
 * Ligne de la revue à jour des réglages actuels du fichier (`live`) et du rangement recalculé (`library` ; absent = celui
 * de l'ouverture). Un dossier de bibliothèque imposé s'affiche aussitôt, sans attendre le recalcul.
 */
export function liveRow(r: StartRecapRow, live: LiveEncode | undefined, library: ReadonlyMap<string, ReviewRow> | undefined): StartRecapRow {
  const lib = library ? (library.get(r.key) ?? null) : r.library;
  if (!live) return { ...r, library: lib };
  const { detail, outputName, outputDir, libraryDir } = live;
  return {
    ...r, detail, outputName, outputDir, preset: live.preset ?? r.preset,
    library: libraryDir
      ? { key: r.key, name: outputName, from: outputDir, to: libraryDir, state: "ready", note: "", checked: true, selectable: true }
      : lib,
  };
}

/** Nom saisi sur une ligne, sans l'extension (fixe), corrigé s'il est impossible sous Windows ; vide = saisie ignorée. */
export function typedName(draft: string, ext: string): string {
  let name = draft.replace(/\s*[\r\n]+\s*/g, " ").trim();
  if (ext && name.toLowerCase().endsWith(ext.toLowerCase())) name = name.slice(0, -ext.length);
  return fixOutputName(name, { ext });
}

/** Même valeur pour toutes les lignes (au moins deux) : la colonne peut sortir du tableau. */
export function commonValue<T>(rows: readonly T[], key: (r: T) => string): string | null {
  if (rows.length < 2) return null;
  const first = key(rows[0]);
  return rows.every((r) => key(r) === first) ? first : null;
}

/** Chemin raccourci : les `keep` derniers dossiers, précédés de « …\ » s'il en manque. */
export function tailPath(path: string, keep = 2): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= keep + 1) return path;
  return `…\\${parts.slice(-keep).join("\\")}`;
}

export interface SizeStory {
  /** Chiffre en grand : taille finale estimée, sinon taille des sources. */
  big: string;
  /** « au lieu de 12,6 Go » ; vide si rien à comparer. */
  aside: string;
  line: string;
  /** Part de la taille d'origine (0 à 1) pour la barre ; `null` = pas de barre. */
  fill: number | null;
}

/** Carte du lot : ce qu'il pèsera. `outMb` : `null` s'il manque une estimation. */
export function sizeStory(sourceMb: number, outMb: number | null, kinds: ReadonlySet<string>): SizeStory {
  if (!(sourceMb > 0)) return { big: "Taille inconnue", aside: "", line: "", fill: null };
  const only = (k: string) => kinds.size === 1 && kinds.has(k);
  if (only("copy")) return { big: `≈ ${formatSize(sourceMb)}`, aside: "", line: "Vidéo copiée sans réencodage : taille à peu près identique", fill: 1 };
  if (only("lowGain")) return { big: `≈ ${formatSize(sourceMb)}`, aside: "", line: "Vidéo déjà compacte : gain faible probable", fill: 1 };
  if (outMb === null) return { big: formatSize(sourceMb), aside: "à l'origine", line: "Taille finale pas encore estimée", fill: null };
  const pct = Math.round((outMb / sourceMb - 1) * 100);
  const diff = formatSize(Math.abs(sourceMb - outMb));
  return {
    big: `≈ ${formatSize(outMb)}`,
    aside: `au lieu de ${formatSize(sourceMb)}`,
    line: pct === 0 ? "Taille à peu près identique" : `${formatGain(pct)} · ${diff} de ${pct < 0 ? "moins" : "plus"}`,
    fill: Math.min(1, outMb / sourceMb),
  };
}

/** Part du temps d'encodage qui reste quand des fichiers sont retirés du lot (la copie ne compte pas, comme dans l'estimation). */
export function timeShare(items: readonly { secs: number; copy: boolean; kept: boolean }[]): number {
  let all = 0;
  let kept = 0;
  for (const x of items) {
    if (x.copy || !(x.secs > 0)) continue;
    all += x.secs;
    if (x.kept) kept += x.secs;
  }
  return all > 0 ? kept / all : 1;
}

/** Réglages du lot repliés : « Originaux conservés · Vérification activée · Rien à la fin ». `action` vide = au cas par cas. */
export function settingsLine(o: { action: SourceAction | ""; verify: boolean; end: string; outDir?: string }): string {
  const originals = { keep: "Originaux conservés", move: "Originaux déplacés", trash: "Originaux à la corbeille", "": "Originaux au cas par cas" }[o.action];
  return [originals, `Vérification ${o.verify ? "activée" : "désactivée"}`, `${o.end} à la fin`, o.outDir && `Sortie : ${tailPath(o.outDir)}`].filter(Boolean).join(" · ");
}

/** Images de la carte : une par œuvre d'abord, puis les fichiers suivants, `max` au plus. */
export function mosaicPick<T>(items: readonly T[], work: (x: T) => string, max = 3): T[] {
  const seen = new Set<string>();
  const first = items.filter((x) => { const w = work(x); return !seen.has(w) && !!seen.add(w); }).slice(0, max);
  return first.length >= max ? first : [...first, ...items.filter((x) => !first.includes(x))].slice(0, max);
}

/** Nom de sortie en trois morceaux : le titre se coupe en premier, l'épisode et l'extension restent lisibles. */
export function nameParts(name: string, episode?: string | null): { head: string; tail: string; ext: string } {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 5 ? name.slice(dot) : "";
  const { head, tail } = splitMiddle(name, episode);
  const cut = (s: string) => (ext && s.endsWith(ext) ? s.slice(0, -ext.length) : s);
  return tail ? { head, tail: cut(tail), ext } : { head: cut(head), tail: "", ext };
}

/** Langues des sous-titres retirés, d'après leurs étiquettes (« sous-titres · eng · ass »). */
export function droppedSubLangs(dropped: readonly string[], langName: (code: string) => string): string {
  return [...new Set(dropped.filter((d) => d.startsWith("sous-titres")).map((d) => d.split(" · ")[1] ?? "").filter(Boolean)
    .map((l) => (l === "langue inconnue" ? l : langName(l))))].join(", ");
}
