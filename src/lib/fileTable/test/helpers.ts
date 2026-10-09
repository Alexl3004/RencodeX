import type { AppFile } from "$lib/stores/types";

export function makeFile(overrides: Partial<AppFile> = {}): AppFile {
  return {
    path: "a",
    filename: "a.mkv",
    size_mb: 100,
    duration_secs: 60,
    fps: 24,
    audio_langs: [],
    sub_langs: [],
    streams: [],
    status: "ready",
    output_name: "a",
    output_ext: ".mkv",
    sub_extract_status: "none",
    external_subs: [],
    ...overrides,
  } as AppFile;
}

export const files = (...specs: [string, AppFile["status"]?][]) =>
  specs.map(([path, status]) => makeFile({ path, filename: path + ".mkv", output_name: path, status: status ?? "ready" }));
