// Modèle ASS : logique pure (aucune dépendance Svelte / Tauri). Réécrit un ASS sans perte (`serializeAss`),
// convertit un SRT en ASS stylé (`toAss`), édite les styles (ajout, modification, renommage, suppression, préréglages)
// et le style d'une réplique, convertit les couleurs ASS ↔ CSS et calcule l'aperçu stylé d'une réplique.
//
// Lecture : `parseAss` (subtitleModel.ts) remplit `track.ass` et `cue.ass`. Conventions :
// - Une réplique dont `text === ass.clean` est réécrite avec son texte brut d'origine (balises intactes) ; une
//   réplique modifiée est réécrite depuis `text` (retours à la ligne → `\N`, balises SRT → ASS), en gardant le
//   bloc de balises de tête d'origine (`{\an8}`, `{\pos(…)}`…).
// - Toutes les fonctions renvoient de nouvelles pistes ; l'entrée n'est jamais modifiée.

import type { AssDoc, AssEvent, AssStyle, CueAss } from "./assTypes";
import { defaultAssStyle, normalizeAssColour, type SubtitleCue, type SubtitleTrack } from "./subtitleModel";

export type { AssDoc, AssStyle, CueAss } from "./assTypes";
export { defaultAssStyle } from "./subtitleModel";

/** Résolution du script d'un SRT converti : tailles et marges exprimées sur une base 1080p. */
export const PLAY_RES_X = 1920;
export const PLAY_RES_Y = 1080;
/** Hauteur de référence de libass quand le script ne déclare pas `PlayResY`. */
const LIBASS_DEFAULT_PLAY_RES_Y = 288;

// ─── Couleurs ────────────────────────────────────────────────────────────────

/** `&HAABBGGRR` → couleur CSS `#rrggbb` et opacité 0..1 (AA = 00 opaque). */
export function assToCss(colour: string): { hex: string; opacity: number } {
  const n = Number.parseInt(normalizeAssColour(colour).slice(2), 16) >>> 0;
  const a = (n >>> 24) & 0xff;
  const b = (n >>> 16) & 0xff;
  const g = (n >>> 8) & 0xff;
  const r = n & 0xff;
  const h = (x: number) => x.toString(16).padStart(2, "0");
  return { hex: `#${h(r)}${h(g)}${h(b)}`, opacity: Math.round(((255 - a) / 255) * 100) / 100 };
}

/** `#rrggbb` + opacité 0..1 → `&HAABBGGRR`. Couleur illisible → blanc. */
export function cssToAss(hex: string, opacity = 1): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const rgb = m ? m[1] : "ffffff";
  const r = rgb.slice(0, 2), g = rgb.slice(2, 4), b = rgb.slice(4, 6);
  const a = Math.round((1 - Math.min(1, Math.max(0, opacity))) * 255).toString(16).padStart(2, "0");
  return `&H${a}${b}${g}${r}`.toUpperCase();
}

/** `&HAABBGGRR` → `rgb(r g b / a)` pour l'aperçu. */
export function assToRgba(colour: string): string {
  const { hex, opacity } = assToCss(colour);
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${opacity})`;
}

// ─── Écriture ────────────────────────────────────────────────────────────────

/** ms → `H:MM:SS.cc` (centisecondes, arrondies). */
export function formatAssTime(ms: number): string {
  const cs = Math.max(0, Math.round(ms / 10));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  const p = (x: number) => String(x).padStart(2, "0");
  return `${h}:${p(m)}:${p(s)}.${p(c)}`;
}

const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
const flag = (b: boolean) => (b ? "-1" : "0");
/** Une virgule dans un nom de style ou de police casserait la ligne : remplacée. */
const field = (s: string) => s.replace(/,/g, ";").trim();

function styleLine(s: AssStyle): string {
  return "Style: " + [
    field(s.name), field(s.fontname), fmtNum(s.fontsize), s.primaryColour, s.secondaryColour, s.outlineColour, s.backColour,
    flag(s.bold), flag(s.italic), flag(s.underline), flag(s.strikeOut), fmtNum(s.scaleX), fmtNum(s.scaleY),
    fmtNum(s.spacing), fmtNum(s.angle), String(s.borderStyle), fmtNum(s.outline), fmtNum(s.shadow), String(s.alignment),
    fmtNum(s.marginL), fmtNum(s.marginR), fmtNum(s.marginV), String(s.encoding),
  ].join(",");
}

/** Balises SRT courantes → balises ASS ; les autres balises `<…>` sont retirées. Retours à la ligne → `\N`. */
export function srtToAssText(text: string): string {
  return text
    .replace(/<\s*(\/?)\s*([ibus])\s*>/gi, (_, close: string, t: string) => `{\\${t.toLowerCase()}${close ? 0 : 1}}`)
    .replace(/<\s*font\b[^>]*\bcolor\s*=\s*["']?#?([0-9a-f]{6})["']?[^>]*>/gi, (_, c: string) => `{\\c${cssToAss(`#${c}`).replace(/^&H00/, "&H")}&}`)
    .replace(/<\s*\/\s*font\s*>/gi, "{\\c}")
    .replace(/<[^>]*>/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n/g, "\\N");
}

/** Texte brut à écrire pour une réplique : l'original si le texte n'a pas changé, sinon reconstruit depuis `text`. */
export function cueRawText(cue: SubtitleCue): string {
  const a = cue.ass;
  if (a && cue.text === a.clean) return a.raw;
  const head = a ? (/^\{[^}]*\}/.exec(a.raw)?.[0] ?? "") : "";
  return head + srtToAssText(cue.text);
}

function eventLine(kind: string, startMs: number, endMs: number, a: Omit<CueAss, "clean" | "raw">, text: string): string {
  return `${kind}: ` + [
    String(a.layer), formatAssTime(startMs), formatAssTime(endMs), field(a.style), field(a.name),
    String(a.marginL), String(a.marginR), String(a.marginV), a.effect.replace(/,/g, ";"), text,
  ].join(",");
}

const CUE_DEFAULTS: Omit<CueAss, "raw" | "clean"> = { layer: 0, style: "Default", name: "", marginL: 0, marginR: 0, marginV: 0, effect: "" };

/** Lignes de `[Script Info]` avec `key: value` posé (remplacé s'il existe, ajouté sinon). */
export function setInfo(info: readonly string[], key: string, value: string): string[] {
  const re = new RegExp(`^${key}\\s*:`, "i");
  const line = `${key}: ${value}`;
  return info.some((l) => re.test(l)) ? info.map((l) => (re.test(l) ? line : l)) : [...info, line];
}

/** Valeur numérique d'une clé de `[Script Info]` (`PlayResY`…), ou `null`. */
export function infoNumber(info: readonly string[], key: string): number | null {
  const re = new RegExp(`^${key}\\s*:\\s*(\\d+(?:\\.\\d+)?)`, "i");
  for (const l of info) {
    const m = re.exec(l);
    if (m) return Number(m[1]);
  }
  return null;
}

/** ASS complet (`ScriptType: v4.00+`, styles V4+, événements triés). Piste sans `ass` → styles par défaut. */
export function serializeAss(track: SubtitleTrack): string {
  const doc = track.ass ?? emptyDoc();
  const info = setInfo(doc.info, "ScriptType", "v4.00+");
  const events: { startMs: number; line: string }[] = [
    ...track.cues.map((c) => ({ startMs: c.startMs, line: eventLine("Dialogue", c.startMs, c.endMs, c.ass ?? CUE_DEFAULTS, cueRawText(c)) })),
    ...doc.passthrough.map((e: AssEvent) => ({ startMs: e.startMs, line: eventLine(e.kind, e.startMs, e.endMs, e, e.raw) })),
  ].sort((a, b) => a.startMs - b.startMs);
  const out = [
    "[Script Info]",
    ...info,
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    ...(doc.styles.length > 0 ? doc.styles : [defaultAssStyle()]).map(styleLine),
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...events.map((e) => e.line),
  ];
  if (doc.extra.length > 0) out.push("", ...doc.extra);
  return out.join("\n") + "\n";
}

// ─── Conversion SRT → ASS ────────────────────────────────────────────────────

function emptyDoc(style: AssStyle = defaultAssStyle()): AssDoc {
  return {
    info: ["Title: RenCodeX", "ScriptType: v4.00+", "WrapStyle: 0", "ScaledBorderAndShadow: yes", `PlayResX: ${PLAY_RES_X}`, `PlayResY: ${PLAY_RES_Y}`, "YCbCr Matrix: None"],
    styles: [{ ...style, name: "Default" }],
    passthrough: [],
    extra: [],
  };
}

/** Texte nettoyé d'un SRT pour l'édition (balises retirées) ; le rendu passe par le texte brut ASS. */
const plain = (text: string) => text.replace(/<[^>]*>/g, "").replace(/\{\\[^}]*\}/g, "");

/**
 * SRT → ASS avec un style « Default » (préréglage ou style fourni). Les balises `<i>`, `<b>`, `<u>`, `<font color>`
 * deviennent des balises ASS dans le texte brut ; `text` garde le texte sans balises. Piste déjà ASS → inchangée.
 */
export function toAss(track: SubtitleTrack, style: AssStyle = defaultAssStyle()): SubtitleTrack {
  if (track.ass) return track;
  const cues = track.cues.map((c) => {
    const clean = plain(c.text);
    return { ...c, text: clean, ass: { ...CUE_DEFAULTS, raw: srtToAssText(c.text), clean } };
  });
  return { ...track, format: "ass", cues, ass: emptyDoc(style) };
}

// ─── Édition des styles ──────────────────────────────────────────────────────

export type StyleResult = { track: SubtitleTrack } | { error: string };

function withDoc(track: SubtitleTrack, doc: Partial<AssDoc>): SubtitleTrack {
  return { ...track, ass: { ...(track.ass ?? emptyDoc()), ...doc } };
}

/** Modifie un style (nom inchangé : voir `renameStyle`). */
export function updateStyle(track: SubtitleTrack, name: string, patch: Partial<Omit<AssStyle, "name">>): StyleResult {
  const styles = track.ass?.styles ?? [];
  if (!styles.some((s) => s.name === name)) return { error: `Style introuvable : ${name}.` };
  return { track: withDoc(track, { styles: styles.map((s) => (s.name === name ? { ...s, ...patch } : s)) }) };
}

/** Nom libre dérivé de `base` (« Style », « Style 2 »…). */
export function freeStyleName(track: SubtitleTrack, base = "Style"): string {
  const taken = new Set((track.ass?.styles ?? []).map((s) => s.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/** Nouveau style, copie de `from` (ou du style par défaut). */
export function addStyle(track: SubtitleTrack, from?: string, name?: string): StyleResult & { name?: string } {
  const styles = track.ass?.styles ?? [];
  const src = styles.find((s) => s.name === from) ?? styles[0] ?? defaultAssStyle();
  const n = name?.trim() ? field(name) : freeStyleName(track, from ? `${from} copie` : "Style");
  if (styles.some((s) => s.name.toLowerCase() === n.toLowerCase())) return { error: `Un style s'appelle déjà « ${n} ».` };
  return { track: withDoc(track, { styles: [...styles, { ...src, name: n }] }), name: n };
}

/** Renomme un style et met à jour les répliques qui l'utilisent. */
export function renameStyle(track: SubtitleTrack, from: string, to: string): StyleResult {
  const name = field(to);
  const styles = track.ass?.styles ?? [];
  if (!name) return { error: "Le nom du style est vide." };
  if (!styles.some((s) => s.name === from)) return { error: `Style introuvable : ${from}.` };
  if (name === from) return { track };
  if (styles.some((s) => s.name.toLowerCase() === name.toLowerCase() && s.name !== from)) return { error: `Un style s'appelle déjà « ${name} ».` };
  const cues = track.cues.map((c) => (c.ass?.style === from ? { ...c, ass: { ...c.ass, style: name } } : c));
  const passthrough = (track.ass?.passthrough ?? []).map((e) => (e.style === from ? { ...e, style: name } : e));
  return { track: { ...withDoc(track, { styles: styles.map((s) => (s.name === from ? { ...s, name } : s)), passthrough }), cues } };
}

/** Supprime un style ; ses répliques passent au premier style restant. Le dernier style ne peut pas être supprimé. */
export function deleteStyle(track: SubtitleTrack, name: string): StyleResult {
  const styles = track.ass?.styles ?? [];
  if (!styles.some((s) => s.name === name)) return { error: `Style introuvable : ${name}.` };
  if (styles.length <= 1) return { error: "Il faut garder au moins un style." };
  const rest = styles.filter((s) => s.name !== name);
  const fallback = rest[0].name;
  const cues = track.cues.map((c) => (c.ass?.style === name ? { ...c, ass: { ...c.ass, style: fallback } } : c));
  return { track: { ...withDoc(track, { styles: rest }), cues } };
}

/** Style d'une réplique. */
export function setCueStyle(track: SubtitleTrack, index: number, style: string): StyleResult {
  const cue = track.cues[index];
  if (!cue) return { error: "Réplique introuvable." };
  if (!(track.ass?.styles ?? []).some((s) => s.name === style)) return { error: `Style introuvable : ${style}.` };
  const ass: CueAss = { ...(cue.ass ?? { ...CUE_DEFAULTS, raw: srtToAssText(cue.text), clean: cue.text }), style };
  return { track: { ...track, cues: track.cues.map((c, k) => (k === index ? { ...c, ass } : c)) } };
}

/** Nombre de répliques par style (styles inconnus des répliques comptés sous leur nom). */
export function styleUsage(track: SubtitleTrack): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of track.cues) {
    const s = c.ass?.style ?? "Default";
    out.set(s, (out.get(s) ?? 0) + 1);
  }
  return out;
}

/** Hauteur de référence des tailles du script (`PlayResY`, sinon la valeur par défaut de libass). */
export function playResY(track: SubtitleTrack): number {
  return infoNumber(track.ass?.info ?? [], "PlayResY") ?? LIBASS_DEFAULT_PLAY_RES_Y;
}

// ─── Préréglages ─────────────────────────────────────────────────────────────

export interface StylePreset {
  id: string;
  label: string;
  /** Valeurs pour un script 1080p ; mises à l'échelle de `PlayResY` par `presetPatch`. */
  style: Partial<Omit<AssStyle, "name">>;
}

const BASE = defaultAssStyle();
export const STYLE_PRESETS: readonly StylePreset[] = [
  { id: "classic", label: "Classique blanc", style: { ...BASE } },
  { id: "yellow", label: "Jaune", style: { ...BASE, primaryColour: "&H0000FFFF" } },
  { id: "box", label: "Fond noir", style: { ...BASE, borderStyle: 3, outline: 10, shadow: 0, outlineColour: "&H60000000", backColour: "&H60000000" } },
  { id: "large", label: "Grand", style: { ...BASE, fontsize: 92, outline: 4, shadow: 2, bold: true } },
];

/** Champs d'un préréglage, tailles ramenées à la résolution du script (fontsize, contour, ombre, marges). */
export function presetPatch(track: SubtitleTrack, preset: StylePreset): Partial<Omit<AssStyle, "name">> {
  const k = playResY(track) / PLAY_RES_Y;
  if (k === 1) return { ...preset.style };
  const s = preset.style;
  const sc = (v: number | undefined) => (v === undefined ? undefined : Math.round(v * k * 10) / 10);
  const out: Partial<Omit<AssStyle, "name">> = { ...s };
  for (const key of ["fontsize", "outline", "shadow", "marginL", "marginR", "marginV"] as const) {
    const v = sc(s[key]);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

/** Polices courantes de Windows (les autres risquent de manquer sur le lecteur). */
export const COMMON_FONTS = ["Arial", "Segoe UI", "Verdana", "Tahoma", "Trebuchet MS", "Calibri", "Georgia", "Times New Roman"] as const;

// ─── Aperçu ──────────────────────────────────────────────────────────────────

/** Réglages CSS d'une réplique stylée, pour une vidéo affichée sur `boxHeight` pixels. */
export interface StyledCuePreview {
  text: string;
  alignment: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  fontStyle: "italic" | "normal";
  color: string;
  /** Contour : épaisseur (px) et couleur ; 0 = aucun. */
  strokeWidth: number;
  strokeColor: string;
  shadow: string;
  /** Fond opaque (`borderStyle` 3) : couleur et marge intérieure en px, sinon `null`. */
  box: { color: string; pad: number } | null;
  marginL: number;
  marginR: number;
  marginV: number;
}

/** Aperçu d'une réplique : style du script (ou par défaut), tailles ramenées à `boxHeight`. Balises de tête `\an` lues. */
export function previewCue(track: SubtitleTrack, cue: SubtitleCue, boxHeight: number): StyledCuePreview {
  const styles = track.ass?.styles ?? [];
  const st = styles.find((s) => s.name === cue.ass?.style) ?? styles.find((s) => s.name === "Default") ?? styles[0] ?? defaultAssStyle();
  const k = boxHeight / playResY(track);
  const an = /\\an([1-9])/.exec(cue.ass ? cueRawText(cue) : cue.text);
  const a = cue.ass;
  const px = (v: number) => Math.max(0, Math.round(v * k * 10) / 10);
  const shadowColor = assToRgba(st.backColour);
  return {
    text: cue.text.replace(/<[^>]*>/g, "").replace(/\{\\[^}]*\}/g, ""),
    alignment: an ? Number(an[1]) : st.alignment,
    fontFamily: st.fontname,
    fontSize: Math.max(4, px(st.fontsize)),
    fontWeight: st.bold ? 700 : 400,
    fontStyle: st.italic ? "italic" : "normal",
    color: assToRgba(st.primaryColour),
    strokeWidth: st.borderStyle === 3 ? 0 : px(st.outline) * 2,
    strokeColor: assToRgba(st.outlineColour),
    shadow: st.shadow > 0 && st.borderStyle !== 3 ? `${px(st.shadow)}px ${px(st.shadow)}px 0 ${shadowColor}` : "none",
    box: st.borderStyle === 3 ? { color: assToRgba(st.outlineColour), pad: px(st.outline) } : null,
    marginL: px(a?.marginL || st.marginL),
    marginR: px(a?.marginR || st.marginR),
    marginV: px(a?.marginV || st.marginV),
  };
}
