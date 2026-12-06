export function formatTime(secs: number): string {
  if (!isFinite(secs) || secs < 0) return "--:--";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = Math.floor(secs % 60);
  if (h > 0) return `${h}h ${String(m).padStart(2,"0")}m ${String(s).padStart(2,"0")}s`;
  if (m > 0) return `${String(m).padStart(2,"0")}m ${String(s).padStart(2,"0")}s`;
  return `${String(s).padStart(2,"0")}s`;
}

/** Espace insécable : l'unité ne se détache jamais du nombre. */
const NBSP = "\u00A0";

/** Nombre à la française (virgule décimale, sans séparateur de milliers). `toFixed` est proscrit pour l'affichage. */
export function frNum(n: number, digits: number): string {
  return new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: false,
  }).format(n);
}

/** « 1 fichier », « 0 erreur », « 9 extraits » : nombre suivi du mot accordé (pluriel à partir de 2, règle française). */
export function plural(n: number, singular: string, pluralForm = `${singular}s`): string {
  return `${n} ${n >= 2 ? pluralForm : singular}`;
}

const FR_DATE = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
const FR_TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });

/** Date et heure locales, année comprise : « 06/11/2026 00:15 » (« -- » si la date est illisible). */
export function formatDateTimeFr(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  return `${FR_DATE.format(d)} ${FR_TIME.format(d)}`;
}

/** Pourcentage français : « 65,3 % » (espace insécable avant « % »). */
export function frPct(n: number, digits = 1): string {
  return `${frNum(n, digits)}${NBSP}%`;
}

/** Sous ce seuil (en %), la taille de sortie est considérée comme identique à la source. */
export const SIZE_UNCHANGED_PCT = 2;

/**
 * Variation de taille entre source et sortie, à partir du ratio de réduction (`ratio_pct`, positif = plus petit).
 * « −57,5 % » (plus léger), « +12,0 % » (plus lourd), « inchangé » à ±2 % près (copie, remux).
 */
export function formatVariation(ratioPct: number | null | undefined): string {
  if (ratioPct == null || !Number.isFinite(ratioPct)) return "—";
  if (Math.abs(ratioPct) <= SIZE_UNCHANGED_PCT) return "inchangé";
  return ratioPct > 0 ? `−${frPct(ratioPct)}` : `+${frPct(-ratioPct)}`;
}

/** Taille (entrée en Mo) : « 709,6 Mo », « 2,03 Go ». Unités françaises, virgule décimale, espace insécable.
 *  Bascule en Go dès 1000 Mo (« 0,98 Go ») : jamais plus de trois chiffres avant la virgule, colonnes alignées. */
export function formatSize(mb: number, mbDigits = 1): string {
  if (mb >= 1000) return `${frNum(mb / 1024, 2)}${NBSP}Go`;
  return `${frNum(mb, mbDigits)}${NBSP}Mo`;
}

export function gainPct(before: number, after: number): string {
  if (before <= 0) return "--";
  return `${(100 * (before - after) / before).toFixed(1)}%`;
}
