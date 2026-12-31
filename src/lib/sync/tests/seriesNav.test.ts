import { describe, expect, it } from "vitest";
import { matchRequest, seriesNav } from "../seriesNav";

type S = { index: number; codec_type: string; language?: string };
const file = (path: string, streams: S[], ext: { path: string; language?: string }[] = [], status = "ready") =>
  ({ path, status, streams, external_subs: ext }) as never;

const A = file("A", [{ index: 0, codec_type: "video" }, { index: 1, codec_type: "audio", language: "jpn" }, { index: 2, codec_type: "subtitle", language: "fre" }, { index: 3, codec_type: "subtitle", language: "fre" }]);
const B = file("B", [{ index: 0, codec_type: "video" }, { index: 4, codec_type: "subtitle", language: "fre" }, { index: 5, codec_type: "subtitle", language: "fre" }, { index: 6, codec_type: "audio", language: "jpn" }]);
const C = file("C", [{ index: 0, codec_type: "video" }, { index: 1, codec_type: "audio", language: "eng" }], [{ path: "c.fr.srt", language: "fre" }]);
const D = file("D", [], [], "queued");

describe("matchRequest", () => {
  it("garde le type, la langue et le rang", () => {
    expect(matchRequest(A, { kind: "subtitle", path: "A", streamIndex: 3 }, B)).toEqual({ kind: "subtitle", path: "B", streamIndex: 5 });
    expect(matchRequest(A, { kind: "audio", path: "A", streamIndex: 1 }, B)).toEqual({ kind: "audio", path: "B", streamIndex: 6 });
  });
  it("passe à un externe de même langue, sinon null", () => {
    expect(matchRequest(A, { kind: "subtitle", path: "A", streamIndex: 2 }, C)).toEqual({ kind: "external", path: "C", externalPath: "c.fr.srt" });
    expect(matchRequest(A, { kind: "audio", path: "A", streamIndex: 1 }, C)).toBeNull();
  });
  it("onglets sans piste et lecteur", () => {
    expect(matchRequest(A, { kind: "cut", path: "A" }, B)).toEqual({ kind: "cut", path: "B" });
    expect(matchRequest(A, { kind: "download", path: "A", result: null, srtPath: "x" }, B)).toEqual({ kind: "add", path: "B" });
    expect(matchRequest(A, { kind: "player", path: "A" }, B)).toEqual({ kind: "player", path: "B" });
    expect(matchRequest(A, { kind: "player", path: "A", sample: true }, B)).toBeNull();
  });
});

describe("seriesNav", () => {
  it("suit l'ordre affiché et ignore les fichiers non prêts", () => {
    const n = seriesNav([A, B, C, D], ["C", "D", "A", "B"], { kind: "chapters", path: "A" });
    expect(n.index).toBe(2);
    expect(n.total).toBe(3);
    expect(n.prev?.file.path).toBe("C");
    expect(n.next?.file.path).toBe("B");
  });
  it("lecteur : tous les fichiers lisibles, terminés compris ; rien depuis l'essai d'encodage", () => {
    const done = file("E", [], [], "done");
    const broken = file("F", [], [], "error");
    const n = seriesNav([A, D, broken, done], ["A", "D", "F", "E"], { kind: "player", path: "D" });
    expect([n.index, n.total, n.prev?.file.path, n.next?.file.path]).toEqual([2, 3, "A", "E"]);
    expect(seriesNav([A, B], ["A", "B"], { kind: "player", path: "A", sample: true })).toMatchObject({ index: 0, prev: null, next: null });
  });
  it("bords de liste", () => {
    const n = seriesNav([A, B], ["A", "B"], { kind: "cut", path: "B" });
    expect(n.next).toBeNull();
    expect(n.prev?.request).toEqual({ kind: "cut", path: "A" });
  });
});

describe("seriesDelayPlan", () => {
  it("classe cibles, ignorés et fichiers sans piste", async () => {
    const { seriesDelayPlan } = await import("../seriesNav");
    const A2 = { ...(A as object), path: "A2" } as never;
    const P = file("P", [], [], "pending");
    const plan = seriesDelayPlan([A, B, C, D, P, A2] as never[], ["A", "A2", "B", "C"], A, { kind: "audio", path: "A", streamIndex: 1 });
    expect(plan.targets.map((t: { file: { path: string }; sameLayout: boolean }) => [t.file.path, t.sameLayout])).toEqual([["A2", true], ["B", false]]);
    expect(plan.noTrack.map((f: { path: string }) => f.path)).toEqual(["C"]);
    expect(plan.blocked.map((b: { reason: string }) => b.reason).sort()).toEqual(["unanalysed"]);
  });
});
