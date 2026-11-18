// reviewView.ts — mise en forme de la revue avant encodage (affichage seul : rien n'est décidé ici).
//   · pistes en mots (« 1 audio · 1 sous-titre », « 1 sous-titre retiré ») ;
//   · colonnes communes à tout le lot, sorties du tableau et montrées une seule fois ;
//   · chemin raccourci par la fin (« …\Série\S01 »), le chemin complet restant en infobulle.

import { plural, type TrackSummary } from "#lib/stores/encoding/startRecap";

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
