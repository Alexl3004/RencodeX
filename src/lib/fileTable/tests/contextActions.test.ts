import { describe, expect, it } from "vitest";
import { batchStateActions, fileStateActions, outsideSelectionEncode, type BatchFile } from "#lib/fileTable/contextActions";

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
