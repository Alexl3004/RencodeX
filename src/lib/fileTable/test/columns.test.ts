import { describe, it, expect } from "vitest";
import { loadHiddenCols, saveHiddenCols, toggleHiddenCol, COLS_KEY } from "../columns";

const fakeStorage = (initial?: string) => {
  const data: Record<string, string> = initial === undefined ? {} : { [COLS_KEY]: initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => { data[k] = v; },
  };
};

describe("colonnes masquables", () => {
  it("toggleHiddenCol ajoute puis retire", () => {
    expect(toggleHiddenCol([], "size")).toEqual(["size"]);
    expect(toggleHiddenCol(["size", "time"], "size")).toEqual(["time"]);
  });
  it("loadHiddenCols ignore les clés inconnues et le JSON invalide", () => {
    expect(loadHiddenCols(fakeStorage('["size","bogus","audio"]'))).toEqual(["size", "audio"]);
    expect(loadHiddenCols(fakeStorage("pas du json"))).toEqual([]);
    expect(loadHiddenCols(fakeStorage('{"a":1}'))).toEqual([]);
    expect(loadHiddenCols(fakeStorage())).toEqual([]);
  });
  it("saveHiddenCols persiste en JSON et ne plante pas si le stockage échoue", () => {
    const s = fakeStorage();
    saveHiddenCols(["subs"], s);
    expect(JSON.parse(s.data[COLS_KEY])).toEqual(["subs"]);
    expect(() => saveHiddenCols(["subs"], { setItem: () => { throw new Error("quota"); } })).not.toThrow();
  });
});
