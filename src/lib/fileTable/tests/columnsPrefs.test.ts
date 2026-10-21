import { describe, it, expect } from "vitest";
import { COLUMN_IDS, sanitizeHiddenCols } from "$lib/fileTable/columns";
import {
  COLUMNS_PREFS_KEY, defaultColumnsPrefs, hiddenFromVisibility, loadColumnsPrefs, reorderColumns,
  sanitizeColumnsPrefs, saveColumnsPrefs, visibilityFromHidden,
} from "$lib/fileTable/columnsPrefs";

const V1_KEY = "rencodex.fileTable.v1";

describe("clé de stockage", () => {
  it("est la v2", () => {
    expect(COLUMNS_PREFS_KEY).toBe("rencodex.fileTable.v2");
  });

  it("ne lit JAMAIS la v1 : seules les lectures de la v2 sont demandées", () => {
    const asked: string[] = [];
    const storage = {
      getItem: (k: string) => { asked.push(k); return k === V1_KEY ? JSON.stringify({ colWidths: { name: 60 } }) : null; },
    };
    expect(loadColumnsPrefs(storage)).toEqual(defaultColumnsPrefs());
    expect(asked).toEqual([COLUMNS_PREFS_KEY]);
  });
});

describe("sanitizeColumnsPrefs", () => {
  it("défauts : 7 colonnes visibles dans l'ordre, aucun override", () => {
    const d = defaultColumnsPrefs();
    expect(d.order).toEqual(["name", "status", "size", "mediaKind", "codec", "audio", "subs"]);
    expect(Object.values(d.visibility).every(Boolean)).toBe(true);
    expect(d.widthOverrides).toEqual({});
  });

  it("entrée invalide → défauts", () => {
    for (const bad of [null, undefined, 42, "x", []]) expect(sanitizeColumnsPrefs(bad)).toEqual(defaultColumnsPrefs());
  });

  it("Nom : toujours visible, toujours en tête, largeur persistée comme les autres", () => {
    const p = sanitizeColumnsPrefs({
      visibility: { name: false, codec: false },
      order: ["codec", "name", "status"],
      widthOverrides: { name: 400, status: 120 },
    });
    expect(p.visibility.name).toBe(true);
    expect(p.visibility.codec).toBe(false);
    expect(p.order[0]).toBe("name");
    expect(p.widthOverrides).toEqual({ name: 400, status: 120 });
  });

  it("ordre : ids inconnus et doublons écartés, colonnes manquantes ajoutées", () => {
    const p = sanitizeColumnsPrefs({ order: ["name", "codec", "codec", "duration", "preset", "size"] });
    expect(p.order).toEqual(["name", "codec", "size", "status", "mediaKind", "audio", "subs"]);
    expect([...p.order].sort()).toEqual([...COLUMN_IDS].sort());
  });

  it("largeurs : bornées au min, arrondies, non finies écartées, ids inconnus écartés", () => {
    const p = sanitizeColumnsPrefs({
      widthOverrides: { status: 5, size: 101.6, codec: "80", audio: Number.NaN, duration: 90 },
    });
    expect(p.widthOverrides).toEqual({ status: 70, size: 102 });
  });

  it("visibilité : booléen invalide → défaut", () => {
    expect(sanitizeColumnsPrefs({ visibility: { codec: "non", audio: false } }).visibility)
      .toMatchObject({ codec: true, audio: false });
  });
});

describe("persistance", () => {
  it("aller-retour, Nom comprise", () => {
    let stored = "";
    const p = defaultColumnsPrefs();
    p.widthOverrides = { status: 120, name: 500 } as typeof p.widthOverrides;
    saveColumnsPrefs(p, { setItem: (_k, v) => { stored = v; } });
    expect(JSON.parse(stored).widthOverrides).toEqual({ status: 120, name: 500 });
    expect(loadColumnsPrefs({ getItem: () => stored }).widthOverrides).toEqual({ status: 120, name: 500 });
  });

  it("JSON invalide / stockage absent → défauts, sans exception", () => {
    expect(loadColumnsPrefs({ getItem: () => "{oops" })).toEqual(defaultColumnsPrefs());
    expect(loadColumnsPrefs(null)).toEqual(defaultColumnsPrefs());
    expect(() => saveColumnsPrefs(defaultColumnsPrefs(), null)).not.toThrow();
  });
});

describe("masquées ⇄ visibilité (sauvegardes / import)", () => {
  it("anciens ids (time, preset) et Nom ignorés", () => {
    expect(sanitizeHiddenCols(["size", "time", "preset", "name", "size", "codec"])).toEqual(["size", "codec"]);
    expect(sanitizeHiddenCols("x")).toEqual([]);
  });

  it("aller-retour", () => {
    const v = visibilityFromHidden(["codec", "subs", "name", "bogus"]);
    expect(v.name).toBe(true);
    expect(hiddenFromVisibility(v)).toEqual(["codec", "subs"]);
  });
});

describe("reorderColumns", () => {
  const order = defaultColumnsPrefs().order;

  it("déplace une colonne hors Nom", () => {
    expect(reorderColumns(order, 4, 1)).toEqual(["name", "codec", "status", "size", "mediaKind", "audio", "subs"]);
  });

  it("refuse de déplacer Nom ou d'y placer une autre colonne", () => {
    expect(reorderColumns(order, 0, 3)).toEqual(order);
    expect(reorderColumns(order, 3, 0)).toEqual(order);
  });

  it("refuse indices invalides ou identiques", () => {
    expect(reorderColumns(order, 2, 2)).toEqual(order);
    expect(reorderColumns(order, -1, 2)).toEqual(order);
    expect(reorderColumns(order, 2, 99)).toEqual(order);
    expect(reorderColumns(order, 1.5, 2)).toEqual(order);
  });
});
