// Modèle de sous-titres : logique pure (aucune dépendance Svelte / Tauri, aucun état, aucun effet
// de bord), testable sans mock. Lit du SRT et de l'ASS/SSA (texte seul), re-minute une piste
// (décalage, échelle, calage sur une ou deux répliques) et retrouve la réplique active à un instant.
//
// Conventions :
// - Toutes les fonctions renvoient de nouvelles pistes ; l'entrée n'est jamais modifiée.
// - Erreur de programmation (index hors bornes, échelle hors plage) → `RangeError`.
// - Saisie utilisateur à valider (calage à deux points) → union `{ ... } | { error }`.
// - Le décodage d'octets est celui de `externalSub.ts` (UTF-8 strict, sinon Windows-1252).

import { decodeSubtitleBytes } from "../stores/files/externalSub";
import type { AssDoc, AssStyle, CueAss } from "./assTypes";

export interface SubtitleCue {
  /** Numéro tel que lu (ou position dans le fichier si absent) ; regénéré à la sérialisation. */
  index: number;
  /** Début en millisecondes, entier >= 0. */
  startMs: number;
  /** Fin en millisecondes, entier >= startMs. */
  endMs: number;
  /** Texte ; retours à la ligne = `\n`. Les balises SRT (`<i>`, `{\an8}`…) sont conservées. */
  text: string;
  /** Réplique d'un ASS : style, colonnes et texte brut (absent pour un SRT). */
  ass?: CueAss;
}

export interface SubtitleTrack {
  /** Triées par `startMs` croissant. */
  cues: SubtitleCue[];
  /** Format d'origine. */
  format: "srt" | "ass" | "ssa";
  /** « utf-8 » ou « windows-1252 » (repli de `decodeSubtitleBytes`). */
  encoding: string;
  /** Présent pour un ASS / SSA (ou un SRT stylé) : en-tête et styles. Réécrit par `serializeAss` (assModel.ts). */
  ass?: AssDoc;
}

/** Échelle acceptée pour un re-minutage (±10 %). */
export const SCALE_MIN = 0.9;
export const SCALE_MAX = 1.1;

/**
 * `activeCues` remonte au plus cette durée avant `timeMs` pour trouver des répliques longues encore
 * actives. Une réplique plus longue que 10 min ne serait pas vue (hypothèse documentée).
 */
const MAX_CUE_SPAN_MS = 600_000;

// ─── Helpers internes ────────────────────────────────────────────────────────

function readInput(input: string | Uint8Array): { text: string; encoding: string } {
  let text: string;
  let encoding = "utf-8";
  if (typeof input === "string") {
    text = input;
  } else {
    const d = decodeSubtitleBytes(input);
    text = d.text;
    if (!d.utf8) encoding = "windows-1252";
  }
  return { text: text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"), encoding };
}

/** Composantes de temps → ms. `frac` = chiffres après le séparateur (« 5 » = 500 ms, « 50 » = 500 ms). */
function toMs(h: string | undefined, m: string, s: string, frac: string): number {
  const ms = Number(frac.padEnd(3, "0").slice(0, 3));
  return ((Number(h ?? 0) * 60 + Number(m)) * 60 + Number(s)) * 1000 + ms;
}

function byStart(a: SubtitleCue, b: SubtitleCue): number {
  return a.startMs - b.startMs;
}

/** Premier indice dont `startMs > timeMs` (cues triées). */
function upperBound(cues: readonly SubtitleCue[], timeMs: number): number {
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid].startMs <= timeMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// ─── SRT ─────────────────────────────────────────────────────────────────────

// « [HH:]MM:SS,mmm --> [HH:]MM:SS,mmm » ; séparateur `,` ou `.`, heures facultatives.
const SRT_TIMING =
  /^(?:(\d+):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})/;

/**
 * Lit un SRT, sans rien exiger de strict : BOM, fins de ligne mélangées, numérotation fausse ou
 * absente, `,` ou `.`, heures absentes, lignes vides multiples. Les balises sont conservées.
 *
 * Choix : une réplique dont `end < start` est **corrigée** (`end = start`) plutôt que rejetée, pour
 * ne pas perdre son texte ; une réplique sans texte, ou dont le minutage est illisible, est ignorée.
 */
export function parseSrt(input: string | Uint8Array): SubtitleTrack {
  const { text, encoding } = readInput(input);
  const lines = text.split("\n");
  const cues: SubtitleCue[] = [];

  let i = 0;
  while (i < lines.length) {
    const m = SRT_TIMING.exec(lines[i].trim());
    if (!m) {
      i++;
      continue;
    }
    const startMs = toMs(m[1], m[2], m[3], m[4]);
    const endMs = Math.max(startMs, toMs(m[5], m[6], m[7], m[8]));
    const prev = i > 0 ? lines[i - 1].trim() : "";
    const index = /^\d+$/.test(prev) ? Number(prev) : cues.length + 1;

    const body: string[] = [];
    let j = i + 1;
    while (j < lines.length) {
      const t = lines[j].trim();
      if (t === "" || SRT_TIMING.test(t)) break;
      // Numéro de la réplique suivante quand la ligne vide séparatrice manque.
      if (/^\d+$/.test(t) && j + 1 < lines.length && SRT_TIMING.test(lines[j + 1].trim())) break;
      body.push(lines[j]);
      j++;
    }
    const cueText = body.join("\n").trim();
    if (cueText !== "") cues.push({ index, startMs, endMs, text: cueText });
    i = j;
  }

  cues.sort(byStart);
  return { cues, format: "srt", encoding };
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

/** ms → `HH:MM:SS,mmm` (valeur négative ou non finie → 0). */
function formatSrtTime(ms: number): string {
  const v = Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : 0;
  const h = Math.floor(v / 3_600_000);
  const m = Math.floor(v / 60_000) % 60;
  const s = Math.floor(v / 1000) % 60;
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)},${pad(v % 1000, 3)}`;
}

/**
 * SRT strict : numérotation 1…N indépendante de `cue.index`, `HH:MM:SS,mmm`, un seul `\n` final.
 * Piste vide → chaîne vide. Les lignes vides à l'intérieur d'un texte sont supprimées (elles
 * couperaient la réplique à la relecture).
 */
export function serializeSrt(track: SubtitleTrack): string {
  if (track.cues.length === 0) return "";
  const blocks = track.cues.map((c, k) => {
    const body = c.text.replace(/\n[ \t]*(?:\n[ \t]*)+/g, "\n");
    return `${k + 1}\n${formatSrtTime(c.startMs)} --> ${formatSrtTime(c.endMs)}\n${body}`;
  });
  return blocks.join("\n\n") + "\n";
}

// ─── ASS / SSA ───────────────────────────────────────────────────────────────

const ASS_TIME = /^(\d+):(\d{1,2}):(\d{1,2})[.,](\d{1,3})$/;
const ASS_DEFAULT_COLUMNS = ["layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text"];

/** Coupe en au plus `n` morceaux ; le dernier garde ses virgules (le texte en contient). */
function splitN(s: string, sep: string, n: number): string[] {
  const out: string[] = [];
  let from = 0;
  while (out.length < n - 1) {
    const k = s.indexOf(sep, from);
    if (k < 0) break;
    out.push(s.slice(from, k));
    from = k + sep.length;
  }
  out.push(s.slice(from));
  return out;
}

function assTimeToMs(raw: string | undefined): number | null {
  const m = raw === undefined ? null : ASS_TIME.exec(raw.trim());
  return m ? toMs(m[1], m[2], m[3], m[4]) : null;
}

/** Retire `{\…}`, `\N` → saut de ligne, `\n` et `\h` → espace. */
function cleanAssText(raw: string): string {
  return raw
    .replace(/\{[^}]*\}/g, "")
    .replace(/\\N/g, "\n")
    .replace(/\\[nh]/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .trim();
}

/**
 * Lit un ASS / SSA. Les `Dialogue:` de `[Events]` deviennent des répliques (texte nettoyé dans `text`, colonnes et
 * texte brut dans `cue.ass`) ; le reste du fichier (en-tête, styles, commentaires, dessins, autres sections) va dans
 * `track.ass`, pour une réécriture sans perte (`serializeAss`, assModel.ts). Les colonnes suivent la ligne
 * `Format:` si elle existe, sinon l'ordre standard. `format` vaut « ssa » si l'en-tête contient `ScriptType: v4.00`
 * (sans `+`), « ass » sinon ; les styles SSA sont ramenés à la forme ASS (alignement, colonnes).
 */
export function parseAss(input: string | Uint8Array): SubtitleTrack {
  const { text, encoding } = readInput(input);
  const format: "ass" | "ssa" = /^\s*ScriptType:\s*v4\.00(?!\+)/im.test(text) ? "ssa" : "ass";

  const cues: SubtitleCue[] = [];
  const doc: AssDoc = { info: [], styles: [], passthrough: [], extra: [] };
  let section = "";
  let columns = ASS_DEFAULT_COLUMNS;
  let styleColumns: string[] = [];

  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const head = /^\[(.+)\]$/.exec(line);
    if (head) {
      section = head[1].trim().toLowerCase();
      if (!KNOWN_SECTIONS.has(section)) doc.extra.push(line);
      continue;
    }
    if (section === "script info") {
      if (line !== "" && !line.startsWith(";")) doc.info.push(line);
      continue;
    }
    if (section === "v4+ styles" || section === "v4 styles" || section === "v4 styles+") {
      const fmt = /^Format:\s*(.*)$/i.exec(line);
      if (fmt) { styleColumns = fmt[1].split(",").map((c) => c.trim().toLowerCase()); continue; }
      const st = /^Style:\s*(.*)$/i.exec(line);
      if (st) doc.styles.push(readStyle(st[1], styleColumns, format));
      continue;
    }
    if (section !== "events") {
      if (section !== "") doc.extra.push(raw.replace(/\s+$/, ""));
      continue;
    }

    const fmt = /^Format:\s*(.*)$/i.exec(line);
    if (fmt) {
      columns = fmt[1].split(",").map((c) => c.trim().toLowerCase());
      continue;
    }
    const ev = /^(Dialogue|Comment):\s*(.*)$/i.exec(line);
    if (!ev) continue;

    const iStart = columns.indexOf("start");
    const iEnd = columns.indexOf("end");
    const iText = columns.indexOf("text");
    if (iStart < 0 || iEnd < 0 || iText < 0) continue;

    const parts = splitN(ev[2], ",", columns.length);
    const startMs = assTimeToMs(parts[iStart]);
    const endMs = assTimeToMs(parts[iEnd]);
    if (startMs === null || endMs === null) continue;
    const col = (name: string) => (columns.indexOf(name) >= 0 ? (parts[columns.indexOf(name)] ?? "").trim() : "");
    const rawText = parts[iText] ?? "";
    const meta = {
      layer: int(col("layer")),
      style: col("style").replace(/^\*/, "") || "Default",
      name: col("name") || col("actor"),
      marginL: int(col("marginl")),
      marginR: int(col("marginr")),
      marginV: int(col("marginv")),
      effect: col("effect"),
      raw: rawText,
    };
    const cueText = cleanAssText(rawText);
    const isDialogue = ev[1].toLowerCase() === "dialogue";
    // Commentaires, dessins (`\p1`) et textes vides : conservés tels quels, jamais édités.
    if (!isDialogue || cueText === "" || /\\p[1-9]/.test(rawText)) {
      doc.passthrough.push({ kind: isDialogue ? "Dialogue" : "Comment", startMs, endMs: Math.max(startMs, endMs), ...meta });
      continue;
    }
    cues.push({ index: 0, startMs, endMs: Math.max(startMs, endMs), text: cueText, ass: { ...meta, clean: cueText } });
  }

  if (doc.styles.length === 0) doc.styles.push(defaultAssStyle());
  while (doc.extra.length > 0 && doc.extra[doc.extra.length - 1] === "") doc.extra.pop();
  cues.sort(byStart);
  cues.forEach((c, k) => (c.index = k + 1));
  return { cues, format, encoding, ass: doc };
}

const KNOWN_SECTIONS = new Set(["script info", "v4+ styles", "v4 styles", "v4 styles+", "events"]);

const int = (s: string): number => {
  const n = Number.parseInt(s, 10);
  return Number.isFinite(n) ? n : 0;
};
const num = (s: string | undefined, fallback: number): number => {
  const n = Number.parseFloat(s ?? "");
  return Number.isFinite(n) ? n : fallback;
};

/** Couleur ASS (`&HAABBGGRR`, `&HBBGGRR`, ou entier décimal SSA) → `&HAABBGGRR` sur 8 chiffres. */
export function normalizeAssColour(s: string | undefined, fallback = "&H00FFFFFF"): string {
  const v = (s ?? "").trim().replace(/&$/, "");
  let n: number | null = null;
  const hex = /^&H([0-9a-f]{1,8})$/i.exec(v);
  if (hex) n = Number.parseInt(hex[1], 16);
  else if (/^-?\d+$/.test(v)) n = Number(v) >>> 0;
  if (n === null || !Number.isFinite(n)) return fallback;
  return `&H${(n >>> 0).toString(16).toUpperCase().padStart(8, "0")}`;
}

/** Style par défaut sur une base 1080p (`PlayResY: 1080`) : texte blanc, contour noir, en bas au centre. */
export function defaultAssStyle(name = "Default"): AssStyle {
  return {
    name, fontname: "Arial", fontsize: 72,
    primaryColour: "&H00FFFFFF", secondaryColour: "&H000000FF", outlineColour: "&H00000000", backColour: "&H80000000",
    bold: false, italic: false, underline: false, strikeOut: false,
    scaleX: 100, scaleY: 100, spacing: 0, angle: 0,
    borderStyle: 1, outline: 3, shadow: 1, alignment: 2,
    marginL: 60, marginR: 60, marginV: 50, encoding: 1,
  };
}

const ASS_STYLE_COLUMNS = [
  "name", "fontname", "fontsize", "primarycolour", "secondarycolour", "outlinecolour", "backcolour", "bold", "italic",
  "underline", "strikeout", "scalex", "scaley", "spacing", "angle", "borderstyle", "outline", "shadow", "alignment",
  "marginl", "marginr", "marginv", "encoding",
];

/** Alignement SSA (1-3 bas, 5-7 haut, 9-11 milieu) → pavé numérique ASS. */
function ssaAlignment(a: number): number {
  if (a >= 9 && a <= 11) return a - 5;
  if (a >= 5 && a <= 7) return a + 2;
  return a >= 1 && a <= 3 ? a : 2;
}

function readStyle(body: string, columns: string[], format: "ass" | "ssa"): AssStyle {
  const cols = columns.length > 0 ? columns : ASS_STYLE_COLUMNS;
  const parts = body.split(",").map((p) => p.trim());
  const get = (name: string): string | undefined => {
    const k = cols.indexOf(name);
    return k >= 0 ? parts[k] : undefined;
  };
  const d = defaultAssStyle(get("name") || "Default");
  const flag = (name: string) => { const v = get(name); return v !== undefined && v !== "" && v !== "0"; };
  const alignment = Math.round(num(get("alignment"), d.alignment));
  return {
    name: d.name,
    fontname: get("fontname") || d.fontname,
    fontsize: num(get("fontsize"), d.fontsize),
    primaryColour: normalizeAssColour(get("primarycolour"), d.primaryColour),
    secondaryColour: normalizeAssColour(get("secondarycolour"), d.secondaryColour),
    outlineColour: normalizeAssColour(get("outlinecolour") ?? get("tertiarycolour"), d.outlineColour),
    backColour: normalizeAssColour(get("backcolour"), d.backColour),
    bold: flag("bold"),
    italic: flag("italic"),
    underline: flag("underline"),
    strikeOut: flag("strikeout"),
    scaleX: num(get("scalex"), 100),
    scaleY: num(get("scaley"), 100),
    spacing: num(get("spacing"), 0),
    angle: num(get("angle"), 0),
    borderStyle: num(get("borderstyle"), 1) === 3 ? 3 : 1,
    outline: num(get("outline"), d.outline),
    shadow: num(get("shadow"), d.shadow),
    alignment: format === "ssa" ? ssaAlignment(alignment) : (alignment >= 1 && alignment <= 9 ? alignment : 2),
    marginL: num(get("marginl"), d.marginL),
    marginR: num(get("marginr"), d.marginR),
    marginV: num(get("marginv"), d.marginV),
    encoding: num(get("encoding"), 1),
  };
}

// ─── Re-minutage ─────────────────────────────────────────────────────────────

export interface RetimingOptions {
  /** Facteur appliqué aux instants (défaut 1). Doit être fini et > 0. */
  scale?: number;
  /** Décalage ajouté après l'échelle, en ms (défaut 0). */
  offsetMs?: number;
  /**
   * `true` (défaut) : tout est ramené à `>= 0`, une réplique tombée avant 0 est conservée en
   * `0 → 0` (durée nulle). `false` : toute réplique dont la fin tombe à `<= 0` est supprimée ; les
   * autres sont conservées, leur début éventuellement négatif étant ramené à 0 (un `startMs`
   * négatif violerait le type `SubtitleCue`).
   */
  clampNegative?: boolean;
}

/**
 * Re-minutage en une seule passe : `t' = round(t × scale + offsetMs)`, puis garde-fous.
 * Ne vérifie pas la plage de `scale` (voir `scaleTrack`), seulement qu'elle est utilisable.
 */
export function retimeTrack(track: SubtitleTrack, options: RetimingOptions = {}): SubtitleTrack {
  const scale = options.scale ?? 1;
  const offsetMs = options.offsetMs ?? 0;
  const clamp = options.clampNegative ?? true;
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new RangeError(`Échelle invalide : ${scale} (nombre fini > 0 attendu).`);
  }
  if (!Number.isFinite(offsetMs)) {
    throw new RangeError(`Décalage invalide : ${offsetMs}.`);
  }

  const cues: SubtitleCue[] = [];
  for (const c of track.cues) {
    const end = Math.round(c.endMs * scale + offsetMs);
    if (!clamp && end <= 0) continue;
    const startMs = Math.max(0, Math.round(c.startMs * scale + offsetMs));
    cues.push({ ...c, startMs, endMs: Math.max(startMs, end) });
  }
  return { ...track, cues };
}

/**
 * Décalage global (positif = plus tard). Une réplique tombée avant 0 est conservée en `0 → 0`
 * (voir `RetimingOptions.clampNegative`).
 */
export function shiftTrack(track: SubtitleTrack, offsetMs: number): SubtitleTrack {
  return retimeTrack(track, { offsetMs });
}

/** Échelle + décalage. `scale` hors `[SCALE_MIN, SCALE_MAX]` → `RangeError`. */
export function scaleTrack(track: SubtitleTrack, scale: number, offsetMs: number): SubtitleTrack {
  if (!Number.isFinite(scale) || scale < SCALE_MIN || scale > SCALE_MAX) {
    throw new RangeError(`Échelle hors plage : ${scale} (attendu entre ${SCALE_MIN} et ${SCALE_MAX}).`);
  }
  return retimeTrack(track, { scale, offsetMs });
}

/** Décalage qui amène la réplique `cueIndex` à `videoTimeMs`. Index invalide → `RangeError`. */
export function syncOnCue(track: SubtitleTrack, cueIndex: number, videoTimeMs: number): { offsetMs: number } {
  if (!Number.isInteger(cueIndex) || cueIndex < 0 || cueIndex >= track.cues.length) {
    throw new RangeError(`Réplique ${cueIndex} introuvable (piste de ${track.cues.length} répliques).`);
  }
  if (!Number.isFinite(videoTimeMs)) {
    throw new RangeError(`Instant vidéo invalide : ${videoTimeMs}.`);
  }
  return { offsetMs: videoTimeMs - track.cues[cueIndex].startMs };
}

export interface TwoPointInput {
  cue1: { startMs: number };
  video1Ms: number;
  cue2: { startMs: number };
  video2Ms: number;
}

/**
 * Calage à deux points : `scale = Δvidéo / Δréplique`, `offsetMs = video1 − cue1 × scale`
 * (valeur non arrondie ; `scaleTrack` arrondit les instants). Saisie utilisateur → on renvoie
 * `{ error }` (message en français) au lieu de lever : deux répliques identiques, valeur non
 * finie, ou échelle hors `[SCALE_MIN, SCALE_MAX]`.
 */
export function computeTwoPointSync(input: TwoPointInput): { scale: number; offsetMs: number } | { error: string } {
  const { cue1, cue2, video1Ms, video2Ms } = input;
  if (![cue1.startMs, cue2.startMs, video1Ms, video2Ms].every(Number.isFinite)) {
    return { error: "Les instants saisis doivent être des nombres." };
  }
  if (cue1.startMs === cue2.startMs) {
    return { error: "Les deux répliques choisies ont le même instant de début : choisissez-en deux distinctes." };
  }
  const scale = (video2Ms - video1Ms) / (cue2.startMs - cue1.startMs);
  if (scale < SCALE_MIN || scale > SCALE_MAX) {
    return {
      error: `Échelle calculée (${scale.toFixed(4)}) hors plage ${SCALE_MIN}–${SCALE_MAX} : vérifiez les deux points.`,
    };
  }
  return { scale, offsetMs: video1Ms - cue1.startMs * scale };
}

const KNOWN_FPS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60] as const;
const FPS_EPSILON = 0.001;

function knownFps(v: number): number | null {
  if (!Number.isFinite(v)) return null;
  return KNOWN_FPS.find((k) => Math.abs(k - v) < FPS_EPSILON) ?? null;
}

/**
 * Échelle pour un sous-titre minuté pour `from` ips sur une vidéo en `to` ips : `from / to`.
 * `null` si l'une des deux cadences n'est pas dans la liste connue (tolérance 0,001).
 */
export function fpsSyncPreset(from: number, to: number): { scale: number; offsetMs: 0 } | null {
  const a = knownFps(from);
  const b = knownFps(to);
  if (a === null || b === null) return null;
  return { scale: a / b, offsetMs: 0 };
}

// ─── Lecture ─────────────────────────────────────────────────────────────────

/**
 * Répliques actives à `timeMs` (`startMs <= timeMs < endMs`), dans l'ordre de la piste, chevauchements
 * compris. Recherche binaire, puis remontée bornée (voir `MAX_CUE_SPAN_MS`). Renvoie les cues de la
 * piste elles-mêmes (pas des copies).
 */
export function activeCues(track: SubtitleTrack, timeMs: number): SubtitleCue[] {
  const cues = track.cues;
  if (cues.length === 0 || !(timeMs >= 0)) return [];
  const out: SubtitleCue[] = [];
  for (let i = upperBound(cues, timeMs) - 1; i >= 0; i--) {
    const c = cues[i];
    if (c.startMs < timeMs - MAX_CUE_SPAN_MS) break;
    if (timeMs < c.endMs) out.push(c);
  }
  return out.reverse();
}

/** Réplique dont `startMs` est le plus proche de `timeMs` (égalité → la plus tôt). Piste vide → `null`. */
export function nearestCue(track: SubtitleTrack, timeMs: number): SubtitleCue | null {
  const cues = track.cues;
  if (cues.length === 0 || !Number.isFinite(timeMs)) return null;
  const after = upperBound(cues, timeMs);
  const before = after > 0 ? cues[after - 1] : null;
  const next = after < cues.length ? cues[after] : null;
  if (!before) return next;
  if (!next) return before;
  return timeMs - before.startMs <= next.startMs - timeMs ? before : next;
}
