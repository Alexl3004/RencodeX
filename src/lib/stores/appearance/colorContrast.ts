// Contraste WCAG entre deux couleurs hex (fonctions pures, sans DOM) : sert à choisir le texte posé sur l'accent
// et à valider les thèmes intégrés (audit design §3.7 : texte d'accent ≥ 4,5:1 sur chaque couche).

function toRgb(hex: string): [number, number, number] {
  const m = hex.replace("#", "");
  const full = m.length === 3 ? m.split("").map((c) => c + c).join("") : m;
  const n = parseInt(full, 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Luminance relative WCAG d'une couleur hex (0 = noir, 1 = blanc). */
export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Rapport de contraste WCAG (1 à 21) entre deux couleurs hex. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export const ON_ACCENT_DARK = "#1a1a1a";
export const ON_ACCENT_LIGHT = "#ffffff";

/**
 * Couleur de texte la plus lisible sur un accent : celle des deux (sombre / blanc) qui donne le meilleur contraste.
 * Remplace l'ancien seuil de luminosité, qui choisissait du blanc à 3,5:1 sur les accents moyens (Midnight, Forest).
 */
export function onAccentFor(accent: string): string {
  return contrastRatio(ON_ACCENT_DARK, accent) >= contrastRatio(ON_ACCENT_LIGHT, accent) ? ON_ACCENT_DARK : ON_ACCENT_LIGHT;
}
