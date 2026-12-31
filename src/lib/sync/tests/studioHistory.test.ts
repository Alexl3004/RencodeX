import { describe, expect, it } from "vitest";
import { COALESCE_MS, createHistory, recorder, trackDraft, type Draft } from "../studioHistory.svelte";

function setup() {
  let t = 0;
  const v = { cut: 0, audio: 0 };
  const h = createHistory(() => t);
  const set = (tool: "cut" | "audio", next: number, key: string | null = null) => {
    const before = v[tool];
    v[tool] = next;
    h.did({ tool, undo: () => (v[tool] = before), redo: () => (v[tool] = next) }, key);
  };
  return { v, h, set, wait: (ms: number) => (t += ms) };
}

describe("historique commun du Studio", () => {
  it("défait dans l'ordre inverse, quel que soit l'outil, puis rétablit", () => {
    const { v, h, set } = setup();
    set("cut", 1); set("audio", 5); set("cut", 2);
    h.undo(); expect(v).toEqual({ cut: 1, audio: 5 });
    h.undo(); expect(v).toEqual({ cut: 1, audio: 0 });
    h.redo(); h.redo(); expect(v).toEqual({ cut: 2, audio: 5 });
    expect(h.canRedo).toBe(false);
    expect(h.redo()).toBe(false);
  });

  it("une nouvelle modification efface ce qui pouvait être rétabli", () => {
    const { h, set } = setup();
    set("cut", 1); h.undo(); set("audio", 3);
    expect(h.canRedo).toBe(false);
  });

  it("regroupe les réglages rapprochés d'une même valeur", () => {
    const { v, h, set, wait } = setup();
    set("audio", 100, "d"); wait(100); set("audio", 200, "d"); wait(COALESCE_MS + 1); set("audio", 300, "d");
    h.undo(); expect(v.audio).toBe(200);
    h.undo(); expect(v.audio).toBe(0);
    expect(h.canUndo).toBe(false);
  });

  it("oublie les étapes d'un outil retiré", () => {
    const { v, h, set } = setup();
    set("audio", 5); set("cut", 1); h.drop("audio");
    h.undo(); expect(v).toEqual({ cut: 0, audio: 5 });
    expect(h.canUndo).toBe(false);
  });

  it("reprend le brouillon d'une visite précédente, à annuler comme à rétablir", () => {
    const h = createHistory();
    const d: Draft<number> = { value: 2, past: [0, 1], future: [4, 3] };
    let shown = d.value;
    const commit = trackDraft(h, "cut", d, (v) => (shown = v));
    h.redo(); expect(shown).toBe(3);
    h.redo(); expect(shown).toBe(4);
    expect(h.canRedo).toBe(false);
    h.undo(); h.undo(); h.undo(); expect(shown).toBe(1);
    commit(9);
    expect(d).toEqual({ value: 9, past: [0, 1], future: [] });
    h.undo(); h.undo(); expect(shown).toBe(0);
    expect(h.canUndo).toBe(false);
    expect(d.future).toEqual([9, 1]);
  });

  it("n'enregistre un réglage que s'il a changé la valeur", () => {
    const h = createHistory();
    let v = 0;
    const set = recorder(h, "audio", () => v, (x) => (v = x));
    set(() => (v = 0)); expect(h.canUndo).toBe(false);
    expect(set(() => { v = 40; return "ok"; })).toBe("ok");
    h.undo(); expect(v).toBe(0);
    h.redo(); expect(v).toBe(40);
  });
});
