// keptSearches.ts — recherches TMDB gardées (Paramètres › Détection) : filtre, plage de sélection et textes de la liste.
// Pur (aucune dépendance Svelte / Tauri), testable seul.

import { tmdbUrl } from "#lib/inspector/detectionView";
import type { DetectionConfig } from "./detectionModel";

/** Une recherche gardée (`CacheRow`, `services/metadata/cache.rs`). */
export interface KeptSearch {
  /** Clé de la ligne, à renvoyer telle quelle pour la supprimer. */
  key: string;
  query_title: string;
  query_year: number | null;
  kind: "movie" | "tv" | "anime" | "any";
  found: boolean;
  /** Première œuvre proposée par TMDB, pas forcément celle retenue pour un fichier. */
  title: string | null;
  /** Identifiant TMDB de cette œuvre. */
  work_id: number | null;
  year: number | null;
  others: number;
  /** Secondes Unix. */
  fetched_at: number;
  expires_at: number;
}

export type KeptFilter = "all" | "found" | "none";

export const KEPT_FILTERS: readonly { id: KeptFilter; label: string }[] = [
  { id: "all", label: "Toutes" },
  { id: "found", label: "Trouvées" },
  { id: "none", label: "Rien trouvé" },
];

export const KIND_LABELS: Readonly<Record<KeptSearch["kind"], string>> = { movie: "Film", tv: "Série", anime: "Animé", any: "Film ou série" };

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Lignes affichées : filtre, puis texte cherché dans le titre envoyé et l'œuvre trouvée (sans accents ni casse). */
export function filterKept(rows: readonly KeptSearch[], filter: KeptFilter, query: string): readonly KeptSearch[] {
  const q = fold(query.trim());
  if (filter === "all" && !q) return rows;
  return rows.filter((r) => (filter === "all" || r.found === (filter === "found")) && fold(`${r.query_title} ${r.title ?? ""}`).includes(q));
}

/** Clés entre la dernière ligne cochée et la ligne cliquée (Maj+clic) ; la ligne seule si l'ancre n'est plus affichée. */
export function keyRange(rows: readonly KeptSearch[], anchor: string | null, key: string): string[] {
  const a = rows.findIndex((r) => r.key === anchor);
  const b = rows.findIndex((r) => r.key === key);
  if (a < 0 || b < 0) return [key];
  return rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.key);
}

export const queryLabel = (r: KeptSearch) => (r.query_year ? `${r.query_title} (${r.query_year})` : r.query_title);

/** Ce qui suit le nom de l'œuvre : « (2004), et 7 autres ». */
export function foundDetail(r: KeptSearch): string {
  const others = r.others > 0 ? `et ${r.others} autre${r.others > 1 ? "s" : ""}` : "";
  return [r.year ? `(${r.year})` : "", others].filter(Boolean).join(", ");
}

/** Page TMDB de l'œuvre affichée ; sans œuvre, la recherche du même titre sur le site. */
export function tmdbPage(r: KeptSearch): { url: string; label: string } {
  const work = tmdbUrl({ provider_id: r.work_id as number, media_type: r.kind === "movie" ? "movie" : "tv" });
  if (r.title && work) return { url: work, label: "Ouvrir sur TMDB" };
  return { url: `https://www.themoviedb.org/search?query=${encodeURIComponent(r.query_title)}`, label: "Chercher sur TMDB" };
}

const DAY_MS = 86_400_000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** « 29 mars », avec l'année dès que le jour seul prêterait à confusion. */
export function shortDay(secs: number, now: Date): string {
  const d = new Date(secs * 1000);
  const far = Math.abs(d.getTime() - now.getTime()) > 300 * DAY_MS;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", ...(far ? { year: "numeric" } : {}) });
}

/** « aujourd'hui », « hier », sinon le jour. */
export function searchedDay(secs: number, now: Date): string {
  const days = Math.round((midnight(now) - midnight(new Date(secs * 1000))) / DAY_MS);
  return days === 0 ? "aujourd'hui" : days === 1 ? "hier" : shortDay(secs, now);
}

const count = (n: number) => `${n} recherche${n > 1 ? "s" : ""}`;

/** Ligne sous la liste : la sélection d'abord, puis le filtre, sinon les durées de conservation. */
export function keptStatus(s: { total: number; shown: number; selected: number; hidden: number }, c: Pick<DetectionConfig, "ttl_found_days" | "ttl_miss_days">): string {
  if (s.selected > 0) {
    const hidden = s.hidden > 0 ? `, dont ${s.hidden} masquée${s.hidden > 1 ? "s" : ""} par le filtre` : "";
    return `${count(s.selected)} sélectionnée${s.selected > 1 ? "s" : ""}${hidden}`;
  }
  if (s.shown < s.total) return `${count(s.shown)} sur ${s.total}`;
  const days = (n: number) => `${n} jour${n > 1 ? "s" : ""}`;
  return `Trouvées : ${days(c.ttl_found_days)}. Rien trouvé : ${days(c.ttl_miss_days)}. Les fichiers déjà reconnus gardent leur type.`;
}

/** Premiers titres d'une suppression à confirmer : « Monster », « Soul » et 3 autres. */
export function namesLine(rows: readonly KeptSearch[], max = 3): string {
  const names = rows.slice(0, max).map((r) => `« ${queryLabel(r)} »`).join(", ");
  const more = rows.length - max;
  return more > 0 ? `${names} et ${more} autre${more > 1 ? "s" : ""}` : names;
}

export const deletedLine = (n: number) =>
  n === 0 ? "Aucune recherche supprimée." : `${count(n)} supprimée${n > 1 ? "s" : ""}. TMDB sera interrogé de nouveau pour ${n > 1 ? "ces titres" : "ce titre"}.`;
