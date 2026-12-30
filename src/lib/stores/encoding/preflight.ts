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

/** Miroir de `OutputDirReport` (commande Rust `check_output_dirs`). */
export interface OutputDirReport {
  dir: string;
  /** ok | missing | invalid_name | no_drive | not_a_directory | not_writable */
  status: string;
  message: string;
  /** La sortie ne pourra pas être écrite dans ce dossier. */
  blocks: boolean;
}

/** Ce que le contrôle a besoin de savoir d'un job. */
export interface PreflightJob {
  job_id: string;
  input_path: string;
  output_path: string;
  /** Ancienne copie de ce fichier, à remplacer quelle que soit la politique du lot. */
  replace_output?: boolean;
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
export type PreflightItemId = "disk" | "unreadable" | "output_dir" | "output_dir_create" | "blocked" | "overwrite" | "replace_copy" | "renamed" | "hdr_h264" | "nvenc";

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
  /** Ce qu'il faut savoir en plus des noms, toujours affiché (pas seulement en infobulle). */
  note?: string;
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
 * - écraser : on remplace l'existant, mais un doublon du lot reste refusé et une vidéo d'origine de la file est gardée
 *   (la sortie est numérotée).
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
    if (outputIsSource) return { outcome: "renamed", reason: "source" };
    return { outcome: c.duplicate ? "blocked" : "overwritten", reason };
  }
  return { outcome: "blocked", reason };
}

const REASON_TEXT: Record<BlockReason, string> = {
  duplicate: "même nom de sortie qu'un autre fichier du lot",
  source: "nom d'une vidéo d'origine de la file",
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
  /** Chemins de TOUTE la file : une sortie ne remplace aucun d'eux. Absent = les seules sources du lot. */
  queuePaths?: readonly string[];
  /** État des dossiers de sortie ; absent ou `null` = non vérifié (on n'affirme rien). */
  outputDirs?: readonly OutputDirReport[] | null;
}

/** Points d'attention tirés du rapport d'espace disque : volume insuffisant / juste, sources illisibles. */
export const DISK_ITEM_IDS: readonly PreflightItemId[] = ["disk", "unreadable"];

/** Constats « disque » et « sources illisibles » d'un rapport (vide = rien à signaler ou rapport indisponible). */
export function diskItems(disk: DiskCheckReport | null | undefined): PreflightItem[] {
  if (!disk || !Array.isArray(disk.volumes)) return [];
  const items: PreflightItem[] = [];
  const s = summarizeDiskReport(disk);
  if (s.level === "insufficient" || s.level === "tight" || s.level === "unknown") {
    items.push({
      id: "disk",
      severity: s.level === "insufficient" ? "error" : "warn",
      title: s.headline,
      ...capped(s.details),
    });
  }
  const n = disk.unreadable_inputs;
  if (n > 0) {
    const names = disk.unreadable_names ?? [];
    items.push({
      id: "unreadable",
      severity: "warn",
      title: `${n} fichier${n > 1 ? "s" : ""} source illisible${n > 1 ? "s" : ""}`,
      ...capped(names),
    });
  }
  return items;
}

export function buildPreflight(input: PreflightInput): PreflightReport {
  const items: PreflightItem[] = [];

  // ── Disque ────────────────────────────────────────────────────────────────
  items.push(...diskItems(input.disk));

  // ── Dossiers de sortie ────────────────────────────────────────────────────
  items.push(...outputDirItems(input.outputDirs ?? null, input.jobs));

  // ── Collisions de noms de sortie ─────────────────────────────────────────
  items.push(...collisionItems(input.collisions, input.jobs, input.policy, input.queuePaths));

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

/** Dossier d'un chemin de sortie (même découpe que `Path::parent` côté Rust pour un chemin Windows). */
export const outputDirOf = (p: string): string => p.replace(/[\\/][^\\/]*$/, "");

/**
 * Dossiers de sortie : inutilisable (nom invalide, lecteur absent, fichier, écriture refusée) → erreur, ces fichiers
 * échoueront ; absent mais créable → information (il sera créé au lancement).
 */
export function outputDirItems(reports: readonly OutputDirReport[] | null, jobs: readonly PreflightJob[]): PreflightItem[] {
  if (!reports || reports.length === 0) return [];
  const jobsIn = (r: OutputDirReport) => jobs.filter((j) => outputDirOf(j.output_path).toLowerCase() === r.dir.toLowerCase());
  const bad = reports.filter((r) => r.blocks);
  const missing = reports.filter((r) => !r.blocks && r.status === "missing");
  const items: PreflightItem[] = [];
  if (bad.length > 0) {
    const files = bad.flatMap(jobsIn);
    const n = files.length;
    items.push({
      id: "output_dir",
      severity: "error",
      title: `${n} ${plural(n, "fichier ne pourra pas être écrit", "fichiers ne pourront pas être écrits")} : dossier de sortie inutilisable`,
      ...capped(bad.map((r) => `${r.dir} — ${r.message}`)),
      paths: files.map((j) => j.input_path),
    });
  }
  if (missing.length > 0) {
    items.push({
      id: "output_dir_create",
      severity: "info",
      title: `${missing.length} ${plural(missing.length, "dossier de sortie sera créé", "dossiers de sortie seront créés")}`,
      ...capped(missing.map((r) => r.dir)),
      paths: missing.flatMap(jobsIn).map((j) => j.input_path),
    });
  }
  return items;
}

/** Constats issus des collisions de noms de sortie. */
export const COLLISION_ITEM_IDS: readonly PreflightItemId[] = ["blocked", "overwrite", "replace_copy", "renamed"];
/** Constats qui dépendent des noms et dossiers de sortie : refaits quand la revue change de dossier. */
export const OUTPUT_ITEM_IDS: readonly PreflightItemId[] = ["output_dir", "output_dir_create", ...COLLISION_ITEM_IDS];

/**
 * Constats des collisions de sortie pour une politique donnée (« Numéroter », « Ignorer », « Écraser »). Séparé de
 * `buildPreflight` pour que la revue les recalcule quand l'utilisateur change de politique sans tout revérifier.
 */
export function collisionItems(
  collisions: readonly OutputCollisionReport[] | null,
  jobs: readonly PreflightJob[],
  policy: OutputExistsPolicy,
  queuePaths: readonly string[] = [],
): PreflightItem[] {
  const items: PreflightItem[] = [];
  if (collisions && collisions.length > 0) {
    const byId = new Map(jobs.map((j) => [j.job_id, j] as const));
    const blocked: string[] = [];
    const sources = new Set([...queuePaths, ...jobs.map((j) => j.input_path)].map(normalize));
    const overwritten: string[] = [];
    const replaced: string[] = [];
    const renamed: string[] = [];
    let besideOriginal = 0;
    const blockedPaths: string[] = [];
    const overwrittenPaths: string[] = [];
    const replacedPaths: string[] = [];
    const renamedPaths: string[] = [];
    for (const c of collisions) {
      const job = byId.get(c.job_id);
      if (!job) continue;
      const isSource = sources.has(normalize(job.output_path));
      const r = collisionOutcome(job.replace_output ? "overwrite" : policy, c, isSource);
      if (!r) continue;
      const name = fileNameOf(job.output_path);
      if (r.outcome === "blocked") { blocked.push(`${REASON_TEXT[r.reason]} : ${name}`); blockedPaths.push(job.input_path); }
      else if (r.outcome === "overwritten" && job.replace_output) { replaced.push(name); replacedPaths.push(job.input_path); }
      else if (r.outcome === "overwritten") { overwritten.push(name); overwrittenPaths.push(job.input_path); }
      else { if (isSource) besideOriginal++; renamed.push(name); renamedPaths.push(job.input_path); }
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
        title: `${overwritten.length} ${plural(overwritten.length, "fichier déjà présent sera remplacé", "fichiers déjà présents seront remplacés")}`,
        ...capped(overwritten),
        note: "L'ancien fichier part à la Corbeille, si l'encodage réussit.",
        paths: overwrittenPaths,
      });
    }
    if (replaced.length > 0) {
      items.push({
        id: "replace_copy",
        severity: "warn",
        title: `${replaced.length} ${plural(replaced.length, "ancienne copie sera remplacée", "anciennes copies seront remplacées")}`,
        ...capped(replaced),
        note: `C'est ${plural(replaced.length, "le résultat du dernier encodage, pas l'original", "le résultat des derniers encodages, pas les originaux")}. Seulement si l'encodage réussit.`,
        paths: replacedPaths,
      });
    }
    if (renamed.length > 0) {
      items.push({
        id: "renamed",
        severity: "info",
        title: `${renamed.length} ${plural(renamed.length, "sortie sera numérotée", "sorties seront numérotées")} (« nom (1) »)`,
        ...capped(renamed),
        ...(besideOriginal > 0 ? { note: "Une vidéo d'origine de la file porte déjà ce nom : elle n'est jamais remplacée." } : {}),
        paths: renamedPaths,
      });
    }
  }
  return items;
}

/** Sources que le lot n'encodera pas : sortie refusée (« Ignorer », nom en double) ou dossier inutilisable. */
export function notEncodedPaths(items: readonly PreflightItem[]): ReadonlySet<string> {
  return new Set(items.filter((i) => i.id === "blocked" || i.id === "output_dir").flatMap((i) => i.paths ?? []));
}

/** Nombre de constats qui demandent l'attention (warn / error) : pour le compteur de la pastille. */
export function attentionCount(r: PreflightReport): number {
  return r.items.filter((i) => needsAttention(i.severity)).length;
}
