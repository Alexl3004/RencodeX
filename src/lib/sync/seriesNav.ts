// seriesNav.ts — Studio : passer au fichier précédent / suivant de la file sans ressortir (travail sur une série).
//
// Logique pure (aucun store). Le calage ouvert sur le fichier voisin est le « même » que l'actuel :
//  - Audio / Sous-titres : piste de même type et même langue, au même rang parmi les pistes de cette langue
//    (2e piste française → 2e piste française), en préférant la même origine (interne / externe) ;
//  - Couper, Chapitres : le même onglet ; Ajouter (recherche ou aperçu téléchargé) : la recherche du voisin ;
//  - lecteur agrandi : le même lecteur ; pas de navigation depuis l'essai d'encodage (propre à un fichier).
// Seuls les fichiers prêts sont proposés (même règle que le calage : en lecture seule sinon) ; pour le lecteur, tous
// ceux qu'il peut montrer, terminés compris.

import { canPlay } from "#lib/inspector/playerTracks";
import type { AppFile } from "#lib/stores/types";
import type { SyncRequest } from "#lib/stores/app/syncView.svelte";

type NavFile = Pick<AppFile, "path" | "status" | "streams" | "external_subs">;

interface TrackSig {
  kind: "audio" | "subtitle";
  lang: string;
  external: boolean;
  /** Rang parmi les pistes de même type et même langue (internes puis externes). */
  rank: number;
  request: SyncRequest;
}

const norm = (l: string | null | undefined) => (l ?? "").trim().toLowerCase();

/** Pistes calables du fichier, avec leur signature (même ordre que `syncEntries`). */
function trackSigs(f: NavFile): TrackSig[] {
  const out: TrackSig[] = [];
  const seen = new Map<string, number>();
  const push = (kind: "audio" | "subtitle", lang: string, external: boolean, request: SyncRequest) => {
    const k = `${kind}|${lang}`;
    const rank = seen.get(k) ?? 0;
    seen.set(k, rank + 1);
    out.push({ kind, lang, external, rank, request });
  };
  for (const st of f.streams) {
    if (st.codec_type !== "audio" && st.codec_type !== "subtitle") continue;
    push(st.codec_type, norm(st.language), false, { kind: st.codec_type, path: f.path, streamIndex: st.index });
  }
  for (const x of f.external_subs ?? []) {
    push("subtitle", norm(x.language), true, { kind: "external", path: f.path, externalPath: x.path });
  }
  return out;
}

function sigOf(f: NavFile, r: SyncRequest): TrackSig | null {
  const key = (q: SyncRequest) =>
    q.kind === "audio" || q.kind === "subtitle" ? `${q.kind}:${q.streamIndex}` : q.kind === "external" ? `external:${q.externalPath}` : "";
  const k = key(r);
  return trackSigs(f).find((s) => key(s.request) === k) ?? null;
}

/** Calage équivalent sur `target` ; `null` si `target` n'a pas de piste correspondante (ou essai d'encodage). */
export function matchRequest(current: NavFile, r: SyncRequest, target: NavFile): SyncRequest | null {
  switch (r.kind) {
    case "player":
      return r.sample ? null : { kind: "player", path: target.path };
    case "cut":
    case "chapters":
      return { kind: r.kind, path: target.path };
    case "add":
    case "download":
      return { kind: "add", path: target.path };
  }
  const sig = sigOf(current, r);
  if (!sig) return null;
  const same = trackSigs(target).filter((s) => s.kind === sig.kind && s.lang === sig.lang);
  if (same.length === 0) return null;
  const pick =
    same.find((s) => s.rank === sig.rank && s.external === sig.external) ??
    same.find((s) => s.rank === sig.rank) ??
    same.find((s) => s.external === sig.external) ??
    same[0];
  return pick.request;
}

export interface SeriesNeighbour {
  file: NavFile;
  /** Calage à ouvrir ; `null` = voisin sans piste correspondante (bouton grisé). */
  request: SyncRequest | null;
}

export interface SeriesNav {
  /** Position du fichier parmi les fichiers prêts (1-based) et leur nombre ; `index` = 0 hors liste. */
  index: number;
  total: number;
  prev: SeriesNeighbour | null;
  next: SeriesNeighbour | null;
}

/**
 * Voisins du fichier calé dans l'ordre affiché de la file (`order` : chemins ; fichiers absents ajoutés à la fin,
 * dans l'ordre de `files`). Seuls les fichiers prêts comptent (lecteur : tous les fichiers lisibles).
 */
export function seriesNav(files: readonly NavFile[], order: readonly string[], r: SyncRequest): SeriesNav {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const listed = new Set<string>();
  const seq: NavFile[] = [];
  for (const p of [...order, ...files.map((f) => f.path)]) {
    if (listed.has(p)) continue;
    listed.add(p);
    const f = byPath.get(p);
    const usable = !!f && (r.kind === "player" ? canPlay(f) : f.status === "ready");
    if (f && (usable || f.path === r.path)) seq.push(f);
  }
  const i = seq.findIndex((f) => f.path === r.path);
  const current = i >= 0 ? seq[i] : null;
  const total = seq.length;
  if (!current || (r.kind === "player" && r.sample)) return { index: 0, total, prev: null, next: null };
  const at = (j: number): SeriesNeighbour | null => {
    const f = seq[j];
    return f ? { file: f, request: matchRequest(current, r, f) } : null;
  };
  return { index: i + 1, total, prev: at(i - 1), next: at(i + 1) };
}

// ── Appliquer un décalage à la série ─────────────────────────────────────────────────────────────────────────────
// Le décalage global d'une piste (audio ou sous-titre) recopié sur la piste équivalente des autres fichiers.
// Les retouches réplique par réplique ne sont jamais recopiées : elles sont propres à chaque épisode.

type PlanFile = NavFile & Pick<AppFile, "filename">;

export type DelayBlockReason = "queued" | "encoding" | "done" | "unanalysed" | "other";

export const DELAY_BLOCK_LABELS: Record<DelayBlockReason, string> = {
  queued: "en file",
  encoding: "en cours d'encodage",
  done: "terminé",
  unanalysed: "non analysé",
  other: "indisponible",
};

export interface DelayTarget {
  file: PlanFile;
  request: SyncRequest;
  /** Mêmes pistes audio / sous-titres que le fichier calé : coché d'office. */
  sameLayout: boolean;
}

export interface SeriesDelayPlan {
  targets: DelayTarget[];
  blocked: { file: PlanFile; reason: DelayBlockReason }[];
  /** Fichiers prêts sans piste équivalente (même type, même langue). */
  noTrack: PlanFile[];
}

const layoutOf = (f: NavFile) =>
  f.streams.filter((s) => s.codec_type === "audio" || s.codec_type === "subtitle").map((s) => `${s.codec_type}:${norm(s.language)}`).join(",");

function delayBlockReason(status: AppFile["status"]): DelayBlockReason {
  switch (status) {
    case "queued": return "queued";
    case "encoding": return "encoding";
    case "done": return "done";
    case "pending":
    case "analysing": return "unanalysed";
    default: return "other";
  }
}

/** Fichiers qui recevraient le décalage de la piste `r` de `current`, dans l'ordre affiché (`order`). */
export function seriesDelayPlan<F extends PlanFile>(files: readonly F[], order: readonly string[], current: F, r: SyncRequest): SeriesDelayPlan {
  const plan: SeriesDelayPlan = { targets: [], blocked: [], noTrack: [] };
  if (r.kind !== "audio" && r.kind !== "subtitle" && r.kind !== "external") return plan;
  const rank = new Map(order.map((p, i) => [p, i]));
  const sorted = [...files].sort((a, b) => (rank.get(a.path) ?? Infinity) - (rank.get(b.path) ?? Infinity));
  const layout = layoutOf(current);
  for (const f of sorted) {
    if (f.path === current.path) continue;
    if (f.status === "pending" || f.status === "analysing") { plan.blocked.push({ file: f, reason: "unanalysed" }); continue; }
    const req = matchRequest(current, r, f);
    if (!req) { if (f.status === "ready") plan.noTrack.push(f); continue; }
    if (f.status !== "ready") { plan.blocked.push({ file: f, reason: delayBlockReason(f.status) }); continue; }
    plan.targets.push({ file: f, request: req, sameLayout: layoutOf(f) === layout });
  }
  return plan;
}
