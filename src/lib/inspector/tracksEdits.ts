// tracksEdits.ts — calcul pur des corrections de pistes (lot B2a).
//
// Chaque fonction reçoit l'état courant (`TrackContext`, `TrackModel`) et RENVOIE les nouvelles
// corrections (`FileTrackEdits`) : rien n'est écrit ici. Le composant garde les effets (écriture
// dans `encoder`, journal) ; l'état reste dans `stores/encoding/trackEdits.ts` et le store — ce
// module ne fait que le calcul, avec les MÊMES règles que celles qui vivaient dans TrackPanel.

import type { AudioCodec, FileTrackEdits, StreamInfo } from "#lib/stores/types";
import {
  ATTR_FLAGS,
  autoIncludedIndexes,
  clearDefaultMany,
  keepIncludedOnLangChange,
  orderedIndexes,
  sameOrder,
  patchEdit,
  setAttrFlag,
  setAttrFlagMany,
  setDefaultFlag,
  setForcedMany,
  setIncluded,
  setIncludedMany,
  sourceFlags,
  type AttrFlag,
  type TrackKind,
} from "#lib/stores/encoding/trackEdits";
import {
  kindOf,
  trackAttr,
  trackAutoTitle,
  trackFlag,
  trackLang,
  type TrackContext,
  type TrackGroup,
  type TrackModel,
} from "./tracksModel";

/** Une langue à écrire dans les surcharges du store (`setAudioOverride` / `setSubOverride`). */
export interface LangChange {
  index: number;
  kind: TrackKind;
  lang: string;
}

/** Résultat d'un changement de langue : surcharges à poser + nouvelles corrections d'inclusion. */
export interface LangPlan {
  edits: FileTrackEdits;
  /** Les corrections diffèrent des actuelles (sinon inutile d'écrire). */
  changed: boolean;
  langChanges: LangChange[];
}

const unmatchedOf = (ctx: TrackContext, kind: TrackKind) => (kind === "audio" ? ctx.audioUnmatched : ctx.subUnmatched);

/**
 * Le fichier gardait toutes ses pistes de ce type faute de langue correspondante, et la nouvelle langue correspond : le
 * repli cesse. Les autres pistes encore gardées sont cochées à la main, pour ne pas disparaître sans avoir été décochées.
 */
function keepOthersAfterMatch(ctx: TrackContext, edits: FileTrackEdits, kind: TrackKind, changed: ReadonlySet<number>, lang: string): FileTrackEdits {
  if (!unmatchedOf(ctx, kind)?.has(lang)) return edits;
  let next = edits;
  for (const s of ctx.streams) {
    if (s.codec_type !== kind || changed.has(s.index)) continue;
    if (next.edits[String(s.index)]?.included === undefined) next = patchEdit(next, s.index, { included: true });
  }
  return next;
}

/** Sélection à appliquer après un changement de langue : en repli, une langue sans correspondance reste gardée d'office. */
function selAfterLang(ctx: TrackContext, kind: TrackKind, lang: string): ReadonlySet<string> {
  const sel = kind === "audio" ? ctx.audioSel : ctx.subSel;
  return unmatchedOf(ctx, kind) ? new Set([...sel, lang]) : sel;
}

const sameEdits = (a: FileTrackEdits, b: FileTrackEdits): boolean => JSON.stringify(a) === JSON.stringify(b);

// ── Langue ───────────────────────────────────────────────────────────────────

/**
 * Corrige la langue d'UNE piste (audio / sous-titre). Ce qui part dans la sortie ne bouge pas tout
 * seul : la case de la piste est figée sur son état actuel (`wasIncluded`). Seule exception : une
 * piste « und » qui reçoit une langue est incluse. `null` = rien à faire (même langue).
 */
export function planSetLang(ctx: TrackContext, s: StreamInfo, lang: string, wasIncluded: boolean): LangPlan | null {
  if (lang === trackLang(s, ctx)) return null;
  const kind = kindOf(s);
  const keep = s.language === "und" && lang !== "und" ? true : wasIncluded;
  const own = keepIncludedOnLangChange(
    ctx.edits,
    ctx.streams,
    kind,
    s.index,
    keep,
    selAfterLang(ctx, kind, lang),
    kind === "audio" ? ctx.audioLangOv : ctx.subLangOv,
    lang,
  );
  const next = keepOthersAfterMatch(ctx, own, kind, new Set([s.index]), lang);
  return { edits: next, changed: !sameEdits(next, ctx.edits), langChanges: [{ index: s.index, kind, lang }] };
}

/**
 * Même règle sur plusieurs pistes. Les langues changées plus tôt dans la boucle comptent pour les
 * suivantes (les surcharges sont cumulées, comme l'écriture immédiate dans le store le faisait).
 */
export function planBulkLang(
  ctx: TrackContext,
  model: TrackModel,
  targets: readonly StreamInfo[],
  lang: string,
): LangPlan {
  let next = ctx.edits;
  const ov: Record<TrackKind, Record<string, string>> = {
    audio: { ...(ctx.audioLangOv ?? {}) },
    subtitle: { ...(ctx.subLangOv ?? {}) },
  };
  const langChanges: LangChange[] = [];
  for (const s of targets) {
    const kind = kindOf(s);
    const current = ov[kind][s.index] ?? s.language;
    if (lang === current) continue;
    const wasIncluded = (kind === "audio" ? model.audio : model.subtitle).incl.has(s.index);
    const keep = s.language === "und" && lang !== "und" ? true : wasIncluded;
    next = keepIncludedOnLangChange(
      next,
      ctx.streams,
      kind,
      s.index,
      keep,
      selAfterLang(ctx, kind, lang),
      ov[kind],
      lang,
    );
    ov[kind][s.index] = lang;
    langChanges.push({ index: s.index, kind, lang });
  }
  for (const kind of ["audio", "subtitle"] as const) {
    const changed = new Set(langChanges.filter((c) => c.kind === kind).map((c) => c.index));
    if (changed.size > 0) next = keepOthersAfterMatch(ctx, next, kind, changed, lang);
  }
  return { edits: next, changed: !sameEdits(next, ctx.edits), langChanges };
}

// ── Inclusion ────────────────────────────────────────────────────────────────

/**
 * Inclut / exclut UNE piste (audio ou sous-titre) de la sortie. Revenir à ce que donnerait la règle de
 * langue retire la correction (la règle automatique reprend la main) ; sinon le choix est figé.
 */
export function setIncludedEdits(ctx: TrackContext, s: StreamInfo, on: boolean): FileTrackEdits {
  const kind = kindOf(s);
  const auto = autoIncludedIndexes(
    ctx.streams,
    kind,
    kind === "audio" ? ctx.audioSel : ctx.subSel,
    kind === "audio" ? ctx.audioLangOv : ctx.subLangOv,
  );
  return setIncluded(ctx.edits, s.index, on, auto);
}

// ── Titre, drapeaux, attributs ───────────────────────────────────────────────

/** Titre identique au titre automatique → plus de correction (la règle automatique reprend la main). */
export function setTitleEdits(ctx: TrackContext, s: StreamInfo, value: string): FileTrackEdits {
  return patchEdit(ctx.edits, s.index, { title: value === trackAutoTitle(s, ctx) ? undefined : value });
}

/** Bascule « par défaut » : la piste désignée est la seule de son type parmi les pistes de la sortie. */
export function toggleDefaultEdits(
  ctx: TrackContext,
  s: StreamInfo,
  group: Pick<TrackGroup, "rows" | "incl" | "defaults">,
): FileTrackEdits {
  const siblings = group.rows.filter((r) => group.incl.has(r.index)).map((r) => r.index);
  return setDefaultFlag(ctx.edits, s.index, !group.defaults.has(s.index), siblings);
}

/** Bascule « forcé » ; retomber sur la valeur de la source retire la correction. */
export function toggleForcedEdits(ctx: TrackContext, s: StreamInfo): FileTrackEdits {
  const next = !trackFlag(s, "forced", ctx);
  const src = sourceFlags(ctx.extras, s.index).forced ?? false;
  return patchEdit(ctx.edits, s.index, { forced: next === src ? undefined : next });
}

/** Bascule un drapeau d'attribut (SDH, AD, commentaire, original). */
export function toggleAttrEdits(ctx: TrackContext, s: StreamInfo, attr: AttrFlag): FileTrackEdits {
  return setAttrFlag(ctx.edits, s.index, attr, !trackAttr(s, attr, ctx), ctx.extras);
}

// ── Réglages audio par piste ─────────────────────────────────────────────────

/** Copier / ré-encoder. Revenir à l'action de la règle du profil retire la correction. `null` = pas de règle. */
export function setAudioActionEdits(ctx: TrackContext, s: StreamInfo, action: "copy" | "reencode"): FileTrackEdits | null {
  const rule = ctx.audioRules[String(s.index)];
  if (!rule) return null;
  return patchEdit(ctx.edits, s.index, {
    audio_action: action === rule.action ? undefined : action,
    // Copier n'a pas de codec cible : un choix de codec antérieur n'a plus de sens.
    ...(action === "copy" ? { audio_codec: undefined } : {}),
  });
}

export function setAudioCodecEdits(ctx: TrackContext, s: StreamInfo, codec: AudioCodec): FileTrackEdits | null {
  const rule = ctx.audioRules[String(s.index)];
  if (!rule) return null;
  return patchEdit(ctx.edits, s.index, { audio_codec: codec === rule.targetCodec ? undefined : codec });
}

export function setNormalizeEdits(ctx: TrackContext, s: StreamInfo, on: boolean): FileTrackEdits {
  return patchEdit(ctx.edits, s.index, { normalize: on ? true : undefined });
}

// ── Actions groupées (sélection multiple) ────────────────────────────────────

/** Pistes d'un type parmi `from`. */
export const targetsOfKind = (kind: TrackKind, from: readonly StreamInfo[]): StreamInfo[] =>
  from.filter((s) => kindOf(s) === kind);

/** Seules les pistes de la SORTIE portent des drapeaux (même règle que les boutons de ligne). */
export function flaggableTracks(model: TrackModel, from: readonly StreamInfo[]): StreamInfo[] {
  return from.filter((s) => (kindOf(s) === "audio" ? model.audio : model.subtitle).incl.has(s.index));
}

/** Pistes de la sortie auxquelles ce drapeau d'attribut s'applique (selon leur type). */
export function attrTargetTracks(model: TrackModel, attr: AttrFlag, from: readonly StreamInfo[]): StreamInfo[] {
  const def = ATTR_FLAGS.find((a) => a.field === attr);
  return flaggableTracks(model, from).filter((s) => (def?.kinds as readonly string[] | undefined)?.includes(s.codec_type));
}

const indexesOf = (list: readonly StreamInfo[]): number[] => list.map((s) => s.index);

export function bulkIncludeEdits(
  ctx: TrackContext,
  model: TrackModel,
  from: readonly StreamInfo[],
  on: boolean,
): FileTrackEdits {
  let next = ctx.edits;
  for (const g of model.groups) next = setIncludedMany(next, indexesOf(targetsOfKind(g.kind, from)), on, g.auto);
  return next;
}

export function bulkForcedEdits(
  ctx: TrackContext,
  model: TrackModel,
  from: readonly StreamInfo[],
  on: boolean,
): FileTrackEdits {
  return setForcedMany(ctx.edits, indexesOf(flaggableTracks(model, from)), on, ctx.extras);
}

export function bulkAttrEdits(
  ctx: TrackContext,
  model: TrackModel,
  from: readonly StreamInfo[],
  attr: AttrFlag,
  on: boolean,
): FileTrackEdits {
  return setAttrFlagMany(ctx.edits, indexesOf(attrTargetTracks(model, attr, from)), attr, on, ctx.extras);
}

export function bulkDefaultOffEdits(ctx: TrackContext, model: TrackModel, from: readonly StreamInfo[]): FileTrackEdits {
  return clearDefaultMany(ctx.edits, indexesOf(flaggableTracks(model, from)));
}

/** Une seule piste « par défaut » par type : possible si chaque type n'a qu'une piste visée, toutes dans la sortie. */
export function canBulkDefault(model: TrackModel, from: readonly StreamInfo[]): boolean {
  const f = flaggableTracks(model, from);
  return f.length > 0 && f.length === from.length && model.groups.every((g) => targetsOfKind(g.kind, f).length <= 1);
}

export function bulkDefaultOnEdits(ctx: TrackContext, model: TrackModel, from: readonly StreamInfo[]): FileTrackEdits {
  let next = ctx.edits;
  for (const g of model.groups) {
    const pick = targetsOfKind(g.kind, from)[0];
    if (!pick) continue;
    const siblings = g.rows.filter((r) => g.incl.has(r.index)).map((r) => r.index);
    next = setDefaultFlag(next, pick.index, true, siblings);
  }
  return next;
}

// ── Ordre de sortie ──────────────────────────────────────────────────────────

/**
 * Déplace la piste `from` juste avant / après la piste `to` DU MÊME TYPE (l'ordre ne vaut qu'au sein de l'audio ou des
 * sous-titres ; la vidéo ne bouge pas). `null` = rien à écrire : types différents, piste inconnue ou ordre inchangé.
 * Écrit `audio_order` / `sub_order` (index de flux, miroir de `order_streams` côté Rust) ; `normalizeTrackEdits`
 * retire la liste quand elle redevient l'ordre naturel.
 */
export function moveTrackEdits(
  ctx: TrackContext,
  from: number,
  to: number,
  side: "before" | "after",
): FileTrackEdits | null {
  const src = ctx.streams.find((s) => s.index === from);
  const dst = ctx.streams.find((s) => s.index === to);
  if (!src || !dst || from === to || src.codec_type !== dst.codec_type) return null;
  if (src.codec_type !== "audio" && src.codec_type !== "subtitle") return null;
  const kind: TrackKind = src.codec_type;
  const current = orderedIndexes(ctx.streams, kind, kind === "audio" ? ctx.edits.audio_order : ctx.edits.sub_order);
  const next = current.filter((i) => i !== from);
  next.splice(next.indexOf(to) + (side === "after" ? 1 : 0), 0, from);
  if (sameOrder(next, current)) return null;
  return kind === "audio" ? { ...ctx.edits, audio_order: next } : { ...ctx.edits, sub_order: next };
}

/** Équivalent clavier (Alt+↑ / Alt+↓) : monte (`-1`) ou descend (`+1`) la piste d'un cran dans son type. `null` en butée. */
export function stepTrackEdits(ctx: TrackContext, index: number, delta: -1 | 1): FileTrackEdits | null {
  const s = ctx.streams.find((x) => x.index === index);
  if (!s || (s.codec_type !== "audio" && s.codec_type !== "subtitle")) return null;
  const kind: TrackKind = s.codec_type;
  const current = orderedIndexes(ctx.streams, kind, kind === "audio" ? ctx.edits.audio_order : ctx.edits.sub_order);
  const neighbour = current[current.indexOf(index) + delta];
  return neighbour === undefined ? null : moveTrackEdits(ctx, index, neighbour, delta < 0 ? "before" : "after");
}
