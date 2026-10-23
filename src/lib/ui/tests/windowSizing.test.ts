import { describe, expect, it } from "vitest";
import { SIZE_STORAGE_KEY, clampOverride, createSizeOverrides, parseOverrides, type KeyValueStorage } from "../windowSizing";

const LIM = { minWidth: 560, minHeight: 320 };
const VP = { width: 1920, height: 1080 };

const memStorage = (init: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } => {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
};

describe("clampOverride (taille manuelle)", () => {
  it("une taille valide reste telle quelle, jamais agrandie", () => {
    expect(clampOverride({ width: 700, height: 400 }, VP, LIM)).toEqual({ width: 700, height: 400 });
  });
  it("recadrée dans le viewport (autre écran, zoom)", () => {
    expect(clampOverride({ width: 3000, height: 3000 }, { width: 1000, height: 700 }, LIM, 48)).toEqual({ width: 976, height: 640 });
  });
  it("jamais sous les minimums", () => {
    expect(clampOverride({ width: 100, height: 100 }, VP, LIM)).toEqual({ width: 560, height: 320 });
  });
});

describe("persistance des overrides", () => {
  it("set / get / has / clear par WindowId, indépendants", () => {
    const st = memStorage();
    const o = createSizeOverrides(st);
    o.set("encoding-audio", { width: 700.4, height: 410.6 });
    expect(o.get("encoding-audio")).toEqual({ width: 700, height: 411 });
    expect(o.has("encoding-presets")).toBe(false);
    o.clear("encoding-audio");
    expect(o.has("encoding-audio")).toBe(false);
  });
  it("survit au redémarrage (nouvelle instance, même stockage)", () => {
    const st = memStorage();
    createSizeOverrides(st).set("settings-ffmpeg", { width: 640, height: 480 });
    expect(createSizeOverrides(st).get("settings-ffmpeg")).toEqual({ width: 640, height: 480 });
    expect(st.data[SIZE_STORAGE_KEY]).toContain("settings-ffmpeg");
  });
  it("JSON corrompu / entrées invalides / stockage absent : pas d'exception", () => {
    expect(parseOverrides("{pas du json")).toEqual({});
    expect(parseOverrides('[1,2]')).toEqual({});
    expect(parseOverrides(JSON.stringify({ a: { width: 1, height: 2 }, b: { width: "x" }, c: null }))).toEqual({ a: { width: 1, height: 2 } });
    const o = createSizeOverrides(null);
    o.set("x", { width: 5, height: 6 });
    expect(o.get("x")).toEqual({ width: 5, height: 6 });
  });
  it("ignore une taille invalide", () => {
    const o = createSizeOverrides(memStorage());
    o.set("x", { width: 0, height: 10 });
    expect(o.has("x")).toBe(false);
  });
});
