import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLiveFrame } from "../liveFrame";

/** Fausse génération d'image : chaque demande attend `finish()`. */
function setup() {
  const pending: { path: string; second: number; done: (src: string) => void; fail: () => void }[] = [];
  let live = 0;
  let max = 0;
  const fetcher = vi.fn((path: string, second: number) => {
    max = Math.max(max, ++live);
    return new Promise<string>((resolve, reject) => {
      pending.push({ path, second, done: (s) => { live--; resolve(s); }, fail: () => { live--; reject(new Error("x")); } });
    });
  });
  return { pending, fetcher, max: () => max, loop: createLiveFrame(fetcher, 10_000) };
}
const settle = () => vi.advanceTimersByTimeAsync(0);

describe("createLiveFrame", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("demande une image tout de suite puis toutes les 10 s, à la position du moment", async () => {
    const t = setup();
    let second = 5;
    const onFrame = vi.fn();
    t.loop.start({ path: "a", second: () => second, onFrame });
    t.pending[0].done("img");
    await settle();
    expect(onFrame).toHaveBeenCalledWith("img", 5);
    second = 42;
    await vi.advanceTimersByTimeAsync(9_999);
    expect(t.fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.fetcher).toHaveBeenLastCalledWith("a", 42);
  });

  it("n'empile jamais les demandes, même lente et redémarrée à chaque progression", async () => {
    const t = setup();
    for (let i = 0; i < 60; i++) {
      t.loop.start({ path: "a", second: () => i, onFrame: () => {} });
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(t.fetcher).toHaveBeenCalledTimes(1);
    expect(t.max()).toBe(1);
  });

  it("fichier changé pendant un calcul : ancienne image ignorée, la nouvelle est demandée aussitôt", async () => {
    const t = setup();
    const a = vi.fn();
    const b = vi.fn();
    t.loop.start({ path: "a", second: () => 1, onFrame: a });
    t.loop.start({ path: "b", second: () => 2, onFrame: b });
    t.pending[0].done("A");
    await settle();
    expect(a).not.toHaveBeenCalled();
    t.pending[1].done("B");
    await settle();
    expect(b).toHaveBeenCalledWith("B", 2);
    expect(t.max()).toBe(1);
  });

  it("arrêté : plus aucune demande ; un échec n'arrête pas le suivi", async () => {
    const t = setup();
    t.loop.start({ path: "a", second: () => 1, onFrame: () => {} });
    t.pending[0].fail();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.fetcher).toHaveBeenCalledTimes(2);
    t.loop.stop();
    t.pending[1].done("x");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.fetcher).toHaveBeenCalledTimes(2);
  });
});
