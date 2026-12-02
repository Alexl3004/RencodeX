// Types partagés de l'extraction de sous-titres (miroir des structs de
// src-tauri/src/commands/extraction.rs — champs en snake_case).

export type ExistsPolicy = "skip" | "overwrite" | "number";
export type ImageMode = "skip" | "copy";

export interface ExtractOptions {
  format: "srt" | "ass";
  dir_mode: "source" | "downloads" | "custom";
  custom_dir: string;
  exists_policy: ExistsPolicy;
  include_title: boolean;
  image_mode: ImageMode;
  /** Regrouper les fichiers extraits dans une archive .zip. */
  zip: boolean;
}

export interface ProbeInput {
  path: string;
  base_name: string;
}

export type Collision = "none" | "exists_skip" | "exists_overwrite" | "renamed";

export interface PlanTrack {
  key: string;
  track_index: number;
  language: string;
  title: string;
  codec: string;
  is_image: boolean;
  forced: boolean;
  sdh: boolean;
  default: boolean;
  action: "text" | "sup" | "none";
  extractable: boolean;
  note: string | null;
  desired_path: string;
  out_path: string;
  collision: Collision;
}

export interface PlanFile {
  path: string;
  error: string | null;
  duration_secs: number;
  tracks: PlanTrack[];
}

export type TrackRunStatus = "pending" | "running" | "ok" | "skipped" | "error" | "cancelled";

export interface TrackResult {
  path: string;
  key: string;
  status: "ok" | "skipped" | "error" | "cancelled";
  out_path: string;
  error: string | null;
}

export interface ExtractSummary {
  results: TrackResult[];
  ok: number;
  skipped: number;
  errors: number;
  cancelled: boolean;
  elapsed_ms: number;
  /** Archive créée (option « Regrouper en .zip »). */
  zip_path: string | null;
  /** Échec de l'archive : les fichiers extraits restent en place. */
  zip_error: string | null;
}

export interface ExtractEvent {
  kind: "file_start" | "progress" | "track" | "file_end";
  file_index: number;
  file_total: number;
  path: string;
  key: string | null;
  status: string | null;
  percent: number;
  error: string | null;
  out_path: string | null;
}

/** `paused` : extraction suspendue (process FFmpeg gelé), reprenable ou annulable. */
export type ExtractPhase = "idle" | "probing" | "ready" | "running" | "paused" | "done";

/** Clé unique d'une piste dans le plan. */
export const trackId = (path: string, key: string) => `${path}::${key}`;
