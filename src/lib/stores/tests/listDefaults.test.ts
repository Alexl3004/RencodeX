import { describe, it, expect } from "vitest";
import { LIST_DEFAULTS_FLAG, LIST_DEFAULTS_KEYS, migrateListDefaults } from "../app/listDefaults";
import { QUEUE_DISPLAY_STORAGE_KEY } from "../app/queueLayout.svelte";
import { APPEARANCE_STORAGE_KEY } from "../appearance/appearance.svelte";

function memory(init: Record<string, unknown> = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), read: (k: string) => JSON.parse(m.get(k) ?? "null") };
}
const { appearance, display } = LIST_DEFAULTS_KEYS;

describe("migrateListDefaults", () => {
  it("lit les mêmes clés que les magasins", () => {
    expect(appearance).toBe(APPEARANCE_STORAGE_KEY);
    expect(display).toBe(QUEUE_DISPLAY_STORAGE_KEY);
  });

  it("anciens défauts enregistrés → deux lignes avec image, le reste est gardé", () => {
    const s = memory({ [appearance]: { listLines: "one", density: "compact" }, [display]: { listThumb: "none", zebra: true } });
    migrateListDefaults(s);
    expect(s.read(appearance)).toEqual({ listLines: "two", density: "compact" });
    expect(s.read(display)).toEqual({ listThumb: "capture", zebra: true });
  });

  it("une miniature déjà choisie : rien ne change", () => {
    const s = memory({ [appearance]: { listLines: "one" }, [display]: { listThumb: "poster" } });
    migrateListDefaults(s);
    expect(s.read(appearance).listLines).toBe("one");
    expect(s.read(display).listThumb).toBe("poster");
  });

  it("ne passe qu'une fois : un retour à une ligne est respecté", () => {
    const s = memory({ [appearance]: { listLines: "one" } });
    migrateListDefaults(s);
    s.setItem(appearance, JSON.stringify({ listLines: "one" }));
    migrateListDefaults(s);
    expect(s.read(appearance).listLines).toBe("one");
  });

  it("stockage vide ou corrompu : pose seulement le témoin", () => {
    const s = memory({ [appearance]: "{cassé" });
    migrateListDefaults(s);
    expect(s.getItem(appearance)).toBe("{cassé");
    expect(s.getItem(display)).toBeNull();
    expect(s.getItem(LIST_DEFAULTS_FLAG)).toBe("2");
  });
});
