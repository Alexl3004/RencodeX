import { describe, expect, it, vi } from "vitest";
vi.mock("#lib/stores/encoder.svelte", () => ({ encoder: {} }));
vi.mock("#lib/stores/files/files.store.svelte", () => ({ filesStore: { files: [] } }));
vi.mock("#lib/stores/encoding/batchRun.svelte", () => ({ batchRun: {} }));
import { cancelQuestion } from "../cancelEncoding";
import { trashableOriginals } from "#lib/stores/encoding/sourceAction";
import type { FileResult } from "#lib/stores/types";

const f = (path: string, status: string) => ({ path, status, name: path });

describe("cancelQuestion", () => {
  it("compte ce qui reste, sans nouvelle tant que rien n'a fini", () => {
    expect(cancelQuestion([f("a", "encoding"), f("b", "queued")], new Set(["a", "b"]), true)).toEqual({ count: 2 });
  });
  it("dit qu'un fichier a fini pendant la question, pas ceux finis avant", () => {
    const q = cancelQuestion([f("z", "done"), f("a", "done"), f("b", "encoding")], new Set(["a", "b"]), true);
    expect(q.count).toBe(1);
    expect(q.news).toContain("« a »");
  });
  it("lot fini, ou autre lot en cours : plus rien à annuler", () => {
    expect(cancelQuestion([f("a", "done")], new Set(["a"]), true).over).toBeTruthy();
    expect(cancelQuestion([f("a", "queued")], new Set(["a"]), false).over).toBeTruthy();
  });
});

describe("trashableOriginals", () => {
  const file = (path: string, over: Partial<FileResult> = {}, status = "done") =>
    ({ path, status, result: { path, output_path: `${path}.out`, status: "ok", verify: { status: "ok" }, ...over } as FileResult });
  it("seulement les fichiers réussis du lot, sans contrôle raté, dont l'original est encore là", () => {
    const files = [
      file("ok"),
      file("averti", { verify: { status: "warning" } as FileResult["verify"] }),
      file("sans-controle", { verify: undefined }),
      { ...file("coupe-sans-controle", { verify: undefined }), cuts: [{}] },
      file("echec", { status: "error" }, "error"),
      file("sans-sortie", { output_path: undefined }),
      file("deja", { source_action: { outcome: "trashed" } as FileResult["source_action"] }),
      file("autre-lot"),
    ];
    const batch = new Set(files.map((x) => x.path).filter((p) => p !== "autre-lot"));
    expect(trashableOriginals(files, batch).map((x) => x.path)).toEqual(["ok", "sans-controle"]);
  });
});
