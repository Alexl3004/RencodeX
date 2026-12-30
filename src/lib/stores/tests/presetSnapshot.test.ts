import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => vi.fn()) }));

const { prefs } = await import("../prefs/prefs.store.svelte");

describe("snapshotGlobals (éditeur de préréglage)", () => {
  beforeEach(() => { prefs.setContainer("mkv"); prefs.applyPreset("balanced"); });

  it("créer un préréglage MP4 ne change ni le conteneur ni la qualité des autres", () => {
    const { crf, activePresetId } = prefs;
    const snap = prefs.snapshotGlobals();
    prefs.setContainer("mp4");
    prefs.setCrf(19);
    snap.restore();
    expect([prefs.container, prefs.crf, prefs.activePresetId]).toEqual(["mkv", crf, activePresetId]);
  });

  it("un groupe voulu commun est gardé, le reste est rétabli", () => {
    const { crf } = prefs;
    const snap = prefs.snapshotGlobals();
    prefs.setContainer("mp4");
    prefs.setCrf(19);
    snap.restore(new Set(["container"]));
    expect([prefs.container, prefs.crf]).toEqual(["mp4", crf]);
  });

  it("des réglages libres (aucun préréglage actif) sont rétablis aussi", () => {
    prefs.setCrf(27);
    const snap = prefs.snapshotGlobals();
    prefs.applyPreset("archive");
    snap.restore();
    expect([prefs.crf, prefs.activePresetId]).toEqual([27, null]);
  });
});
