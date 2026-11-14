import { describe, expect, it } from "vitest";
import { kindHeads } from "../pisteCardModel";

const k = (...kinds: ("video" | "audio" | "subtitle")[]) => kinds.map((kind) => ({ kind }));

describe("kindHeads", () => {
  it("kindHeads", () => {
    // ouvre une série par type et compte ses pistes
    {
      const heads = kindHeads(k("video", "audio", "audio", "subtitle", "subtitle", "subtitle"));
      expect([...heads]).toEqual([
        [0, { kind: "video", count: 1 }],
        [1, { kind: "audio", count: 2 }],
        [3, { kind: "subtitle", count: 3 }],
      ]);
    }
    // garde l'ordre reçu : une source entrelacée donne plusieurs séries
    {
      const heads = kindHeads(k("video", "audio", "subtitle", "audio"));
      expect([...heads.keys()]).toEqual([0, 1, 2, 3]);
    }
    // n'affiche aucun en-tête avec un seul type ou sans piste
    {
      expect(kindHeads(k("audio", "audio")).size).toBe(0);
      expect(kindHeads([]).size).toBe(0);
    }
  });
});
