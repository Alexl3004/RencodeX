import { describe, expect, it } from "vitest";
import { planRowClick, selectAllOf, type RowClickInput } from "#lib/fileTable/selection";
import type { AppFile } from "#lib/stores/types";

const f = (path: string, status: AppFile["status"]) => ({ path, status, sub_langs: [] }) as unknown as AppFile;
const files = [f("a", "ready"), f("b", "done"), f("c", "ready"), f("d", "encoding")];
const click = (file: AppFile, over: Partial<RowClickInput> = {}) => planRowClick({
  file, files, shiftKey: false, ctrlKey: true, anchorPath: "a",
  encodeSelectionMode: false, extractSelectionMode: false, selectedForEncoding: new Set(), ...over,
});

describe("sélection de la file (ALE-154)", () => {
  it("tout sélectionner prend aussi les fichiers terminés, pas celui en cours", () => {
    expect(selectAllOf(files)).toEqual({ encode: ["a", "c"], state: ["b"] });
  });
  it("clic puis Ctrl+clic garde le premier fichier", () => {
    expect(click(files[2])).toMatchObject({ setEncodeSelection: ["a"], toggleEncode: true });
    expect(click(files[2], { anchorPath: "b" })).toMatchObject({ setStateSelection: ["b"], setEncodeSelection: null, toggleEncode: true });
  });
  it("sélection déjà commencée, même fichier ou case cochée : seul le fichier visé bascule", () => {
    expect(click(files[2], { encodeSelectionMode: true }).setEncodeSelection).toBeNull();
    expect(click(files[0]).setEncodeSelection).toBeNull();
    expect(click(files[2], { onBox: true }).setEncodeSelection).toBeNull();
  });
});
