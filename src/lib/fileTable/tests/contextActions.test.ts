import { describe, expect, it } from "vitest";
import { batchStateActions, fileStateActions, outsideSelectionEncode, stateActionOfShortcut, type BatchFile } from "#lib/fileTable/contextActions";

const f = (path: string, status: BatchFile["status"] = "ready"): BatchFile => ({ path, status } as BatchFile);
const files = [f("a"), f("b"), f("c"), f("d", "done")];

describe("outsideSelectionEncode", () => {
  it("offers the checked files when the clicked one is outside the selection", () => {
    const a = outsideSelectionEncode(files[2], files, { encoding: false }, new Set(["a", "b"]));
    expect(a?.label).toBe("Encoder la sélection (2)");
    expect(a?.paths).toEqual(["a", "b"]);
    expect(a?.disabled).toBeUndefined();
  });
  it("is null when the clicked file is part of the selection or nothing is checked", () => {
    expect(outsideSelectionEncode(files[0], files, { encoding: false }, new Set(["a", "b"]))).toBeNull();
    expect(outsideSelectionEncode(files[0], files, { encoding: false }, new Set())).toBeNull();
  });
  it("ignores files that cannot be launched and is disabled while encoding", () => {
    expect(outsideSelectionEncode(files[0], files, { encoding: false }, new Set(["d"]))).toBeNull();
    expect(outsideSelectionEncode(files[2], files, { encoding: true }, new Set(["a"]))?.disabled).toBeTruthy();
  });
});

describe("batchStateActions", () => {
  it("names the batch encode « Encoder la sélection (N) »", () => {
    const [enc] = batchStateActions([files[0], files[1]], { encoding: false, paused: false, canMoveFirst: false });
    expect(enc.label).toBe("Encoder la sélection (2)");
  });
});

describe("fileStateActions : Réencoder un fichier terminé", () => {
  const done = (result: object) => ({ status: "done", result } as unknown as Parameters<typeof fileStateActions>[0]);
  it("proposé sur un fichier terminé, désactivé pendant un encodage ou si la source est partie", () => {
    const ok = fileStateActions(done({ path: "D:/out/a.mkv" }), { encoding: false, paused: false, canMoveFirst: false });
    expect(ok.find((a) => a.id === "reencode-same")).toMatchObject({ label: "Réencoder ce fichier", disabled: undefined });
    const busy = fileStateActions(done({ path: "D:/out/a.mkv" }), { encoding: true, paused: false, canMoveFirst: false });
    expect(busy.find((a) => a.id === "reencode-same")?.disabled).toBeTruthy();
  });
});

describe("Réencoder plusieurs fichiers terminés (ALE-154)", () => {
  const ctx = { encoding: false, paused: false, canMoveFirst: false };
  const done = (path: string) => ({ path, status: "done", result: { path: `D:/out/${path}` } }) as unknown as BatchFile;
  it("porte sur toute la sélection, et Entrée aussi", () => {
    const batch = [done("a"), done("b")];
    const actions = fileStateActions(batch[0], { ...ctx, batch });
    const again = actions.filter((a) => a.id === "reencode-same");
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ label: "Réencoder les 2 fichiers", paths: ["a", "b"] });
    expect(stateActionOfShortcut("file-encode", actions)?.id).toBe("reencode-same");
  });
  it("Entrée encode d'abord les fichiers prêts d'une sélection mixte", () => {
    const batch = [done("a"), f("b")];
    expect(stateActionOfShortcut("file-encode", fileStateActions(batch[0], { ...ctx, batch }))).toMatchObject({ id: "encode", paths: ["b"] });
  });
  it("Entrée ne fait rien pendant un encodage", () => {
    expect(stateActionOfShortcut("file-encode", fileStateActions(done("a"), { ...ctx, encoding: true }))).toBeNull();
  });
});
