// preflight.ts
// « Contrôles avant encodage » : agrège ce qu'on peut dire AVANT de lancer le lot
//   - espace disque (rapport de `check_disk_space`) et sources illisibles ;
//   - collisions de noms de sortie (commande `check_output_collisions`), avec la CONSÉQUENCE
//     selon la politique « si le fichier existe » (ignorer / écraser / numéroter), mêmes règles
//     que `effective_collision` côté Rust.
// Pur (aucune dépendance Svelte / Tauri) → testable seul. Informatif : ne bloque jamais le lancement.
// Les avertissements de pistes ne sont pas encore agrégés ici (ils se calculent dans le TrackPanel).

import { summarizeDiskReport, type DiskCheckReport } from "./diskSpace";
import type { OutputExistsPolicy } from "../types";

/** Miroir de `CollisionReport` (commande Rust `check_output_collisions`). */
export interface OutputCollisionReport {
  job_id: string;
  /** Un autre fichier du lot vise déjà ce nom de sortie. */
  duplicate: boolean;
  /** Le fichier de sortie existe déjà (ou c'est la source elle-même). */
  already_exists: boolean;
}

/** Ce que le contrôle a besoin de savoir d'un job. */
export interface PreflightJob {
  job_id: string;
  input_path: string;
  output_path: string;
  /** Pour l'avertissement HDR + H.264 (absents = pas de contrôle). */
  video_mode?: string;
  video_codec?: string;
  /** Tag HDR de la source (« HDR10 », « DV »… ; vide = SDR). */
  hdr_tag?: string;
  color_transfer?: string;
}

export type PreflightSeverity = "info" | "warn" | "error";
export type PreflightLevel = "ok" | PreflightSeverity;

/** `nvenc` : test de la carte graphique, ajouté par la revue pendant qu'elle est ouverte (voir nvencPreflight.ts). */
export type PreflightItemId = "disk" | "unreadable" | "blocked" | "overwrite" | "renamed" | "hdr_h264" | "nvenc";

export interface PreflightItem {
  id: PreflightItemId;
  severity: PreflightSeverity;
  title: string;
  /** Au plus `MAX_LINES` lignes de détail. */
  lines: string[];
  /** Lignes non affichées (« … et N autres »). */
  more: number;
  /** Sources concernées (`input_path`), quand le constat vise des fichiers précis : la revue s'en sert pour les montrer. */
  paths?: string[];
}

export interface PreflightReport {
  /** Le plus grave des constats ; « ok » = rien à signaler. */
  level: PreflightLevel;
  items: PreflightItem[];
}

export const MAX_LINES = 4;

const RANK: Record<PreflightLevel, number> = { ok: 0, info: 1, warn: 2, error: 3 };

export function worstLevel(levels: readonly PreflightLevel[]): PreflightLevel {
  return levels.reduce<PreflightLevel>((a, b) => (RANK[b] > RANK[a] ? b : a), "ok");
}

/** Faut-il alerter l'utilisateur (pastille visible) ? Les simples infos restent dans le popover. */
export function needsAttention(level: PreflightLevel): boolean {
  return level === "warn" || level === "error";
}

/** Source HDR / Dolby Vision : tag HDR renseigné, ou fonction de transfert PQ / HLG. */
export function isHdrSource(j: Pick<PreflightJob, "hdr_tag" | "color_transfer">): boolean {
  const trc = (j.color_transfer ?? "").toLowerCase();
  return (j.hdr_tag ?? "").trim() !== "" || trc === "smpte2084" || trc === "arib-std-b67";
}

/** Réencodage H.264 (NVENC 8 bits) d'une source HDR / DV : la sortie perd le HDR, sans tone-mapping. */
export function isHdrToH264(j: Pick<PreflightJob, "video_mode" | "video_codec" | "hdr_tag" | "color_transfer">): boolean {
  return j.video_mode !== "copy" && (j.video_codec ?? "").trim().toLowerCase() === "h264" && isHdrSource(j);
}

const normalize = (p: string) => p.replace(/\//g, "\\").toLowerCase();
const fileNameOf = (p: string) => p.split(/[\\/]/).pop() || p;
const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

export type CollisionOutcome = "blocked" | "overwritten" | "renamed";
export type BlockReason = "duplicate" | "source" | "exists";

/**
 * Conséquence d'une collision selon la politique (miroir de `effective_collision`) :
 * - ignorer : tout est refusé ; - numéroter : rien ne bloque, on renomme ;
 * - écraser : on remplace l'existant, mais un doublon du lot ou une sortie == source restent refusés.
 */
export function collisionOutcome(
  policy: OutputExistsPolicy,
  c: Pick<OutputCollisionReport, "duplicate" | "already_exists">,
  outputIsSource: boolean,
): { outcome: CollisionOutcome; reason: BlockReason } | null {
  if (!c.duplicate && !c.already_exists) return null;
  const reason: BlockReason = c.duplicate ? "duplicate" : outputIsSource ? "source" : "exists";
  if (policy === "number") return { outcome: "renamed", reason };
  if (policy === "overwrite") {
    return c.duplicate || outputIsSource
      ? { outcome: "blocked", reason }
      : { outcome: "overwritten", reason };
  }
  return { outcome: "blocked", reason };
}

const REASON_TEXT: Record<BlockReason, string> = {
  duplicate: "même nom de sortie qu'un autre fichier du lot",
  source: "la sortie est le fichier source lui-même",
  exists: "le fichier de sortie existe déjà",
};

function capped(lines: string[]): Pick<PreflightItem, "lines" | "more"> {
  return { lines: lines.slice(0, MAX_LINES), more: Math.max(0, lines.length - MAX_LINES) };
}

export interface PreflightInput {
  /** `null` = vérification impossible (on n'affirme rien). */
  disk: DiskCheckReport | null;
  /** `null` = vérification impossible (ancien backend, erreur) ; `[]` = aucune collision. */
  collisions: readonly OutputCollisionReport[] | null;
  jobs: readonly PreflightJob[];
  policy: OutputExistsPolicy;
}

export function buildPreflight(input: PreflightInput): PreflightReport {
  const items: PreflightItem[] = [];

  // ── Disque ────────────────────────────────────────────────────────────────
  if (input.disk && Array.isArray(input.disk.volumes)) {
    const s = summarizeDiskReport(input.disk);
    if (s.level === "insufficient" || s.level === "tight" || s.level === "unknown") {
      items.push({
        id: "disk",
        severity: s.level === "insufficient" ? "error" : "warn",
        title: s.headline,
        ...capped(s.details),
      });
    }
    const n = input.disk.unreadable_inputs;
    if (n > 0) {
      const names = input.disk.unreadable_names ?? [];
      items.push({
        id: "unreadable",
        severity: "warn",
        title: `${n} fichier${n > 1 ? "s" : ""} source illisible${n > 1 ? "s" : ""}`,
        ...capped(names),
      });
    }
  }

  // ── Collisions de noms de sortie ─────────────────────────────────────────
  if (input.collisions && input.collisions.length > 0) {
    const byId = new Map(input.jobs.map((j) => [j.job_id, j] as const));
    const blocked: string[] = [];
    const overwritten: string[] = [];
    const renamed: string[] = [];
    const blockedPaths: string[] = [];
    const overwrittenPaths: string[] = [];
    const renamedPaths: string[] = [];
    for (const c of input.collisions) {
      const job = byId.get(c.job_id);
      if (!job) continue;
      const isSource = normalize(job.input_path) === normalize(job.output_path);
      const r = collisionOutcome(input.policy, c, isSource);
      if (!r) continue;
      const name = fileNameOf(job.output_path);
      if (r.outcome === "blocked") { blocked.push(`${name} — ${REASON_TEXT[r.reason]}`); blockedPaths.push(job.input_path); }
      else if (r.outcome === "overwritten") { overwritten.push(name); overwrittenPaths.push(job.input_path); }
      else { renamed.push(name); renamedPaths.push(job.input_path); }
    }
    if (blocked.length > 0) {
      items.push({
        id: "blocked",
        severity: "error",
        title: `${blocked.length} fichier${blocked.length > 1 ? "s" : ""} ne ser${blocked.length > 1 ? "ont" : "a"} pas encodé${blocked.length > 1 ? "s" : ""}`,
        ...capped(blocked),
        paths: blockedPaths,
      });
    }
    if (overwritten.length > 0) {
      items.push({
        id: "overwrite",
        severity: "warn",
        title: `${overwritten.length} ${plural(overwritten.length, "fichier existant sera écrasé", "fichiers existants seront écrasés")}`,
        ...capped(overwritten),
        paths: overwrittenPaths,
      });
    }
    if (renamed.length > 0) {
      items.push({
        id: "renamed",
        severity: "info",
        title: `${renamed.length} ${plural(renamed.length, "sortie sera numérotée", "sorties seront numérotées")} (« nom (1) »)`,
        ...capped(renamed),
        paths: renamedPaths,
      });
    }
  }

  // ── HDR / Dolby Vision encodé en H.264 : sortie 8 bits sans HDR, aucun tone-mapping ──
  const hdrToH264 = input.jobs.filter(isHdrToH264);
  if (hdrToH264.length > 0) {
    const n = hdrToH264.length;
    items.push({
      id: "hdr_h264",
      severity: "warn",
      title: `${n} ${plural(n, "source HDR / Dolby Vision sera encodée", "sources HDR / Dolby Vision seront encodées")} en H.264 (8 bits, sans HDR)`,
      ...capped(hdrToH264.map((j) => `${fileNameOf(j.input_path)} — sortie 8 bits sans HDR ni Dolby Vision, sans tone-mapping : couleurs potentiellement ternes`)),
      paths: hdrToH264.map((j) => j.input_path),
    });
  }

  return { level: worstLevel(items.map((i) => i.severity)), items };
}

/** Nombre de constats qui demandent l'attention (warn / error) : pour le compteur de la pastille. */
export function attentionCount(r: PreflightReport): number {
  return r.items.filter((i) => needsAttention(i.severity)).length;
}
