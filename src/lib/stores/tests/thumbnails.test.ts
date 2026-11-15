import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { ThumbnailStore, toJpegDataUri } from "#lib/stores/app/thumbnails.svelte";

/** Fetcher contrôlable : chaque appel attend qu'on le résolve. */
function deferredFetcher() {
  const calls: { path: string; resolve: (v: string) => void; reject: (e: unknown) => void }[] = [];
  const fetcher = (path: string) => new Promise<string>((resolve, reject) => calls.push({ path, resolve, reject }));
  return { calls, fetcher };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("ThumbnailStore", () => {
  it("ThumbnailStore", async () => {
    // ne lance que deux générations à la fois, puis enchaîne
    {
      const { calls, fetcher } = deferredFetcher();
      const s = new ThumbnailStore(fetcher, 2);
      s.request("a", "00:00:05");
      s.request("b", "00:00:05");
      s.request("c", "00:00:05");
      expect(calls.map((c) => c.path)).toEqual(["a", "b"]);
      calls[0].resolve("data:a");
      await flush();
      expect(calls.map((c) => c.path)).toEqual(["a", "b", "c"]);
      expect(s.get("a")).toEqual({ status: "ok", src: "data:a" });
      expect(s.get("c")).toEqual({ status: "loading" });
    }
    // ne redemande pas une vignette connue, et note l'échec
    {
      const { calls, fetcher } = deferredFetcher();
      const s = new ThumbnailStore(fetcher, 2);
      s.request("a", "00:00:05");
      s.request("a", "00:00:05");
      expect(calls).toHaveLength(1);
      calls[0].reject(new Error("ffmpeg"));
      await flush();
      expect(s.get("a")).toEqual({ status: "error" });
    }
    // retire de la file une demande annulée avant son tour
    {
      const { calls, fetcher } = deferredFetcher();
      const s = new ThumbnailStore(fetcher, 1);
      s.request("a", "x");
      s.request("b", "x");
      s.cancel("b");
      expect(s.get("b")).toBeUndefined();
      expect(calls.map((c) => c.path)).toEqual(["a"]);
    }
    // oublie les plus anciennes au-delà du plafond
    {
      const s = new ThumbnailStore((p) => Promise.resolve(`data:${p}`), 4, 2);
      s.request("a", "x");
      s.request("b", "x");
      s.request("c", "x");
      await flush();
      expect([...s.states.keys()]).toEqual(["b", "c"]);
    }
  });
});

describe("toJpegDataUri", () => {
  it("préfixe le base64 brut renvoyé par generate_thumbnail, laisse une data URI telle quelle", () => {
    expect(toJpegDataUri("/9j/4AAQ")).toBe("data:image/jpeg;base64,/9j/4AAQ");
    expect(toJpegDataUri("data:image/png;base64,xx")).toBe("data:image/png;base64,xx");
  });
});
