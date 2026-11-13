// Style des sous-titres appliqué à l'encodage (réglage global, Paramètres › Préréglages › Sous-titres) : forme
// envoyée au backend (`SubtitleStyle` de models.rs, clés snake_case), valeurs par défaut, nettoyage d'une valeur lue,
// et passage par le modèle ASS (`AssStyle`) pour réutiliser les champs et l'aperçu de l'éditeur de styles.

import { STYLE_PRESETS, defaultAssStyle, type AssStyle } from "./assModel";

/** Miroir de `SubtitleStyle` (Rust). Tailles en pixels d'une image 1080p, couleurs ASS `&HAABBGGRR`. */
export interface SubtitleStyle {
  enabled: boolean;
  font: string;
  size: number;
  bold: boolean;
  italic: boolean;
  primary_colour: string;
  outline_colour: string;
  outline: number;
  shadow: number;
  opaque_box: boolean;
  alignment: number;
  margin_v: number;
}

export const DEFAULT_SUBTITLE_STYLE: Readonly<SubtitleStyle> = Object.freeze({
  enabled: false,
  font: "Arial",
  size: 72,
  bold: false,
  italic: false,
  primary_colour: "&H00FFFFFF",
  outline_colour: "&H00000000",
  outline: 3,
  shadow: 1,
  opaque_box: false,
  alignment: 2,
  margin_v: 50,
});

const ASS_COLOUR = /^&H[0-9A-F]{8}$/i;
const clamp = (v: unknown, min: number, max: number, fb: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fb;

/** Valeur lue (fichier de préférences) → style valide ; champ absent ou invalide → valeur par défaut. */
export function sanitizeSubtitleStyle(raw: unknown): SubtitleStyle {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof SubtitleStyle, unknown>>;
  const d = DEFAULT_SUBTITLE_STYLE;
  const colour = (v: unknown, fb: string) => (typeof v === "string" && ASS_COLOUR.test(v) ? v.toUpperCase() : fb);
  const align = clamp(r.alignment, 1, 9, d.alignment);
  return {
    enabled: r.enabled === true,
    font: typeof r.font === "string" && r.font.trim() ? r.font.trim().replace(/,/g, " ") : d.font,
    size: clamp(r.size, 4, 400, d.size),
    bold: r.bold === true,
    italic: r.italic === true,
    primary_colour: colour(r.primary_colour, d.primary_colour),
    outline_colour: colour(r.outline_colour, d.outline_colour),
    outline: clamp(r.outline, 0, 40, d.outline),
    shadow: clamp(r.shadow, 0, 40, d.shadow),
    opaque_box: r.opaque_box === true,
    alignment: Math.round(align),
    margin_v: clamp(r.margin_v, 0, 1000, d.margin_v),
  };
}

/** Style d'encodage → style ASS (champs de l'éditeur, aperçu). */
export function toAssStyle(s: SubtitleStyle): AssStyle {
  return {
    ...defaultAssStyle(),
    fontname: s.font,
    fontsize: s.size,
    bold: s.bold,
    italic: s.italic,
    primaryColour: s.primary_colour,
    outlineColour: s.outline_colour,
    backColour: s.opaque_box ? s.outline_colour : "&H80000000",
    borderStyle: s.opaque_box ? 3 : 1,
    outline: s.outline,
    shadow: s.shadow,
    alignment: s.alignment,
    marginV: s.margin_v,
  };
}

/** Modification d'un style ASS → modification du style d'encodage (champs non représentés ignorés). */
export function fromAssPatch(p: Partial<AssStyle>): Partial<SubtitleStyle> {
  const out: Partial<SubtitleStyle> = {};
  if (p.fontname !== undefined) out.font = p.fontname;
  if (p.fontsize !== undefined) out.size = p.fontsize;
  if (p.bold !== undefined) out.bold = p.bold;
  if (p.italic !== undefined) out.italic = p.italic;
  if (p.primaryColour !== undefined) out.primary_colour = p.primaryColour;
  if (p.outlineColour !== undefined) out.outline_colour = p.outlineColour;
  if (p.outline !== undefined) out.outline = p.outline;
  if (p.shadow !== undefined) out.shadow = p.shadow;
  if (p.borderStyle !== undefined) out.opaque_box = p.borderStyle === 3;
  if (p.alignment !== undefined) out.alignment = p.alignment;
  if (p.marginV !== undefined) out.margin_v = p.marginV;
  return out;
}

/** Champs d'un préréglage de l'éditeur (base 1080p), en style d'encodage. */
export function presetStyle(presetId: string): Partial<SubtitleStyle> | null {
  const p = STYLE_PRESETS.find((x) => x.id === presetId);
  return p ? fromAssPatch(p.style) : null;
}
