import { describe, it, expect, vi, beforeEach } from "vitest";

// Le nom de sortie suit les pistes cochées / décochées du panneau « Pistes » (correctif : il restait figé).
const STREAMS = [
  { index: 0, codec_type: "video", codec_name: "hevc", language: "und" },
  { index: 1, codec_type: "audio", codec_name: "ac3", language: "jpn" },
  { index: 2, codec_type: "audio", codec_name: "ac3", language: "fre" },
  { index: 3, codec_type: "subtitle", codec_name: "subrip", language: "fre" },
  { index: 4, codec_type: "subtitle", codec_name: "subrip", language: "eng" },
];

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: Record<string, unknown>) => {
    if (cmd === "analyze_file") {
      const path = args.path as string;
      return Promise.resolve({
        path, filename: path.split("/").pop(), size_mb: 100, duration_secs: 3600, fps: 24,
        audio_langs: ["jpn", "fre"], sub_langs: ["fre", "eng"], streams: STREAMS, hdr_format: "",
      });
    }
    if (cmd === "clean_filename") {
      return Promise.resolve({
        title: "Film", year: "2020", season_episode: "", edition: "", resolution: "1080p",
        source: "", hdr: "", provider: "", audio_tags: "", suggested: "",
      });
    }
    return Promise.resolve(undefined);
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => vi.fn()) }));

import { filesStore } from "../files/files.store.svelte";
import { applyTrackInclusion, computeFileOutputName } from "../files/outputName";
import type { FileTrackEdits, StreamInfo } from "../types";

const none: FileTrackEdits = { edits: {}, audio_order: [], sub_order: [] };
const off = (...idx: number[]): FileTrackEdits => ({
  edits: Object.fromEntries(idx.map((i) => [String(i), { included: false }])), audio_order: [], sub_order: [],
});
const on = (...idx: number[]): FileTrackEdits => ({
  edits: Object.fromEntries(idx.map((i) => [String(i), { included: true }])), audio_order: [], sub_order: [],
});
const S = STREAMS as unknown as StreamInfo[];

describe("applyTrackInclusion (pur)", () => {
  const sel = (...l: string[]) => new Set(l);
  it("applyTrackInclusion (pur)", () => {
    // aucune case modifiée à la main : mêmes objets rendus
    {
      const a = sel("jpn", "fre"), b = sel("fre");
      const r = applyTrackInclusion(S, a, b, undefined, undefined, none);
      expect(r.streams).toBe(S);
      expect(r.selAudio).toBe(a);
      expect(applyTrackInclusion(S, a, b, undefined, undefined, undefined).selSubs).toBe(b);
    }
    // piste décochée : retirée des flux du nom (audio et sous-titres), la vidéo reste
    {
      const r = applyTrackInclusion(S, sel("jpn", "fre"), sel("fre", "eng"), undefined, undefined, off(1, 4));
      expect(r.streams.map((s) => s.index)).toEqual([0, 2, 3]);
    }
    // piste cochée à la main dont la langue n'est pas cochée : sa langue entre dans le nom
    {
      const r = applyTrackInclusion(S, sel("fre"), sel("fre"), undefined, undefined, on(1, 4));
      expect(r.selAudio.has("jpn")).toBe(true);
      expect(r.selSubs.has("eng")).toBe(true);
      expect(r.streams.map((s) => s.index)).toContain(1);
    }
    // ne modifie pas les ensembles reçus
    {
      const a = sel("fre");
      applyTrackInclusion(S, a, sel("fre"), undefined, undefined, on(1));
      expect([...a]).toEqual(["fre"]);
    }
    // langue corrigée (override) prise en compte pour une piste cochée
    {
      const r = applyTrackInclusion(S, sel("fre"), sel("fre"), { "1": "eng" }, undefined, on(1));
      expect(r.selAudio.has("eng")).toBe(true);
    }
  });
});

describe("filesStore — le nom suit les pistes retirées", () => {
  beforeEach(async () => {
    filesStore.clearAll();
    for (const l of ["jpn", "fre"]) if (!filesStore.selAudio.has(l)) filesStore.toggleAudioLang(l);
    await filesStore.addFiles(["/v/Film.mkv"]);
  });
  const file = () => filesStore.files[0];

  it("filesStore — le nom suit les pistes retirées", async () => {
    const resetBeforeTest = async () => {
      filesStore.clearAll();
      for (const l of ["jpn", "fre"]) if (!filesStore.selAudio.has(l)) filesStore.toggleAudioLang(l);
      await filesStore.addFiles(["/v/Film.mkv"]);
    };
    // retirer une piste audio recalcule le nom, la remettre le rétablit
    {
      await resetBeforeTest();
      const full = file().output_name;
      filesStore.setFileTrackEdits(file().path, off(1));            // retire l'audio japonais
      expect(file().output_name).not.toBe(full);
      filesStore.setFileTrackEdits(file().path, none);              // plus rien de corrigé
      expect(file().output_name).toBe(full);
    }
    // le nom correspond au calcul pur avec les pistes restantes
    {
      await resetBeforeTest();
      filesStore.setFileTrackEdits(file().path, off(1));
      expect(file().output_name).not.toContain("undefined");
      expect(file().output_name_edited).toBeUndefined();
    }
    // un nom édité à la main n'est pas écrasé
    {
      await resetBeforeTest();
      filesStore.renameFile(file().path, "Mon nom.mkv");
      filesStore.setFileTrackEdits(file().path, off(1));
      expect(file().output_name).toBe("Mon nom.mkv");
    }
  });
});
