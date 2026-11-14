import { describe, it, expect, vi, beforeEach } from "vitest";

// `recomputeNames` appelle `clean_filename` (Rust) : on le simule.
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string) => {
    if (cmd === "clean_filename") {
      return Promise.resolve({
        title: "Nouveau Titre", year: "2021", season_episode: "", edition: "", resolution: "1080p",
        source: "BluRay", hdr: "", provider: "", audio_tags: "", suggested: "",
      });
    }
    return Promise.resolve(undefined);
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(() => Promise.resolve(() => {})),
}));

import { filesStore } from "../files.store.svelte";
import type { AppFile, CleanedName } from "../../types";

const cleaned = (over: Partial<CleanedName> = {}): CleanedName => ({
  title: "Mon Film", year: "2020", season_episode: "", edition: "", resolution: "1080p",
  source: "BluRay", hdr: "", provider: "", audio_tags: "", suggested: "", ...over,
});

const file = (over: Partial<AppFile> = {}): AppFile => ({
  path: "a", filename: "film.mkv", size_mb: 1000, duration_secs: 3600, fps: 24,
  audio_langs: ["fre"], sub_langs: [],
  streams: [{ index: 0, codec_type: "audio", codec_name: "aac", language: "fre" }],
  status: "ready", output_name: "ancien.mkv", output_ext: "mkv",
  sub_extract_status: "none", external_subs: [], cleaned: cleaned(), ...over,
});

const byPath = (p: string) => filesStore.files.find((f) => f.path === p)!;

beforeEach(() => {
  filesStore.clearAll();
});

describe("refreshOutputNames — nom édité à la main", () => {
  it("refreshOutputNames — nom édité à la main", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
    };
    // fichier renommé à la main : nom conservé
    {
      resetBeforeTest();
      filesStore.files = [file({ output_name: "Mon nom à moi", output_name_edited: true })];
      filesStore.refreshOutputNames();
      expect(byPath("a")).toMatchObject({ output_name: "Mon nom à moi", output_name_edited: true });
    }
    // fichier non édité : nom recalculé
    {
      resetBeforeTest();
      filesStore.files = [file()];
      filesStore.refreshOutputNames();
      expect(byPath("a").output_name).toContain("Mon Film");
      expect(byPath("a").output_name).not.toBe("ancien.mkv");
    }
    // mélange : seul le fichier édité est épargné
    {
      resetBeforeTest();
      filesStore.files = [
        file({ path: "a", output_name: "Édité", output_name_edited: true }),
        file({ path: "b" }),
      ];
      filesStore.refreshOutputNames();
      expect(byPath("a").output_name).toBe("Édité");
      expect(byPath("b").output_name).toContain("Mon Film");
    }
    // force: true écrase le nom édité et efface le drapeau
    {
      resetBeforeTest();
      filesStore.files = [file({ output_name: "Édité", output_name_edited: true })];
      filesStore.refreshOutputNames({ force: true });
      expect(byPath("a").output_name).toContain("Mon Film");
      expect(byPath("a").output_name_edited).toBeUndefined();
    }
  });
});

describe("recomputeNames — nom édité à la main", () => {
  it("recomputeNames — nom édité à la main", async () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
    };
    // fichier renommé à la main : nom conservé (cleaned mis à jour, rien de compté)
    {
      resetBeforeTest();
      filesStore.files = [file({ output_name: "Mon nom à moi", output_name_edited: true })];
      const r = await filesStore.recomputeNames(["a"]);
      expect(byPath("a")).toMatchObject({ output_name: "Mon nom à moi", output_name_edited: true });
      expect(byPath("a").cleaned?.title).toBe("Nouveau Titre");
      expect(r.changed).toBe(0);
    }
    // fichier non édité : nom recalculé d'après le nouveau cleaned
    {
      resetBeforeTest();
      filesStore.files = [file()];
      const r = await filesStore.recomputeNames(["a"]);
      expect(byPath("a").output_name).toContain("Nouveau Titre");
      expect(r.changed).toBe(1);
    }
    // force: true écrase le nom édité
    {
      resetBeforeTest();
      filesStore.files = [file({ output_name: "Édité", output_name_edited: true })];
      await filesStore.recomputeNames(["a"], { force: true });
      expect(byPath("a").output_name).toContain("Nouveau Titre");
      expect(byPath("a").output_name_edited).toBeUndefined();
    }
  });
});
