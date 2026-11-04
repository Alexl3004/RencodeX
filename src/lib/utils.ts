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

/** Nombre à la française (virgule décimale), sans dépendre de l'ICU du moteur. */
export function frNum(n: number, digits: number): string {
  return n.toFixed(digits).replace(".", ",");
}

/** Taille (entrée en Mo) : « 709,6 Mo », « 2,03 Go ». Unités françaises, virgule décimale, espace insécable. */
export function formatSize(mb: number, mbDigits = 1): string {
  if (mb >= 1024) return `${frNum(mb / 1024, 2)}${NBSP}Go`;
  return `${frNum(mb, mbDigits)}${NBSP}Mo`;
}

export function gainPct(before: number, after: number): string {
  if (before <= 0) return "--";
  return `${(100 * (before - after) / before).toFixed(1)}%`;
}
