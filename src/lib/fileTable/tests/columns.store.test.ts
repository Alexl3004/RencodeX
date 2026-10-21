import { describe, it, expect, beforeEach, vi } from "vitest";
import { ColumnsStore } from "$lib/fileTable/columns.store.svelte";
import { COLUMNS_PREFS_KEY } from "$lib/fileTable/columnsPrefs";
import { NAME_MIN } from "$lib/fileTable/columnWidths";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => { data[k] = v; },
  };
}

describe("ColumnsStore", () => {
  let storage: ReturnType<typeof fakeStorage>;
  let store: ColumnsStore;
  beforeEach(() => {
    storage = fakeStorage();
    store = new ColumnsStore(storage);
    store.setContainerWidth(960);
  });

  it("premier lancement : défauts", () => {
    expect(store.visibleIds).toEqual(["name", "status", "size", "mediaKind", "codec", "audio", "subs"]);
    expect(store.hidden).toEqual([]);
    expect(store.widths.name).toBe(300);
    expect(store.tableWidth).toBe(300 + 90 + 70 + 90 + 80 + 100 + 100);
  });

  it("ignore une v1 présente dans le stockage", () => {
    const s = new ColumnsStore(fakeStorage({ "rencodex.fileTable.v1": JSON.stringify({ colWidths: { name: 60 } }) }));
    expect(s.widthOverrides).toEqual({});
  });

  it("la largeur du conteneur est mémorisée (valeur invalide ignorée) sans changer les colonnes", () => {
    store.setContainerWidth(1200);
    expect(store.widths.name).toBe(300);
    store.setContainerWidth(Number.NaN);
    expect(store.containerWidth).toBe(1200);
  });

  it("resize : la colonne grandit seule (la table s'allonge), l'override est mémorisé", () => {
    const before = store.tableWidth;
    store.resize("status", 30);
    expect(store.widths.status).toBe(120);
    expect(store.widths.name).toBe(300);
    expect(store.tableWidth).toBe(before + 30);
    expect(store.widthOverrides).toEqual({ status: 120 });
  });

  it("resize avec `base` : delta cumulé depuis le début du glissement (pas de dérive)", () => {
    const base = store.widths;
    store.resize("status", 20, base);
    store.resize("status", 35, base);
    expect(store.widths.status).toBe(125);
  });

  it("resize : borné au minimum ; Nom est redimensionnable", () => {
    store.resize("status", -5000);
    expect(store.widths.status).toBe(70);
    store.resize("name", -5000);
    expect(store.widths.name).toBe(NAME_MIN);
    store.resize("name", 80);
    expect(store.widths.name).toBe(NAME_MIN + 80);
  });

  it("resize : écriture différée, puis persistée", () => {
    vi.useFakeTimers();
    try {
      store.resize("codec", 10);
      expect(storage.data[COLUMNS_PREFS_KEY]).toBeUndefined();
      vi.advanceTimersByTime(250);
      const saved = JSON.parse(storage.data[COLUMNS_PREFS_KEY]);
      expect(saved.widthOverrides).toEqual({ codec: 90 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("toggleVisibility : masque, la table raccourcit ; Nom refusée", () => {
    expect(store.toggleVisibility("mediaKind")).toBe(true);
    expect(store.visibleIds).not.toContain("mediaKind");
    expect(store.hidden).toEqual(["mediaKind"]);
    expect(store.tableWidth).toBe(300 + 90 + 70 + 80 + 100 + 100);
    expect(store.toggleVisibility("name")).toBe(false);
    expect(store.visibility.name).toBe(true);
  });

  it("une colonne masquée qui réapparaît retrouve sa largeur mémorisée", () => {
    store.resize("codec", 20);
    store.toggleVisibility("codec");
    store.toggleVisibility("codec");
    expect(store.widths.codec).toBe(100);
  });

  it("reorder : refuse tout ce qui touche à la position 0", () => {
    expect(store.reorder(0, 2)).toBe(false);
    expect(store.reorder(2, 0)).toBe(false);
    expect(store.order[0]).toBe("name");
    expect(store.reorder(4, 1)).toBe(true);
    expect(store.order.slice(0, 3)).toEqual(["name", "codec", "status"]);
  });

  it("set(list) : API historique (import), ids invalides ignorés", () => {
    store.set(["size", "time", "preset", "name"]);
    expect(store.hidden).toEqual(["size"]);
    store.set([]);
    expect(store.hidden).toEqual([]);
  });

  it("reset : tout revient aux défauts et est persisté", () => {
    store.resize("status", 30);
    store.toggleVisibility("audio");
    store.reorder(4, 1);
    store.reset();
    expect(store.widthOverrides).toEqual({});
    expect(store.hidden).toEqual([]);
    expect(store.order).toEqual(["name", "status", "size", "mediaKind", "codec", "audio", "subs"]);
    expect(JSON.parse(storage.data[COLUMNS_PREFS_KEY]).widthOverrides).toEqual({});
  });

  it("recharge ce qui a été persisté", () => {
    store.toggleVisibility("subs");
    store.reorder(4, 2);
    store.resize("status", 15);
    store.save();
    const again = new ColumnsStore(storage);
    expect(again.hidden).toEqual(["subs"]);
    expect(again.order[2]).toBe("codec");
    expect(again.widthOverrides).toEqual({ status: 105 });
  });
});
