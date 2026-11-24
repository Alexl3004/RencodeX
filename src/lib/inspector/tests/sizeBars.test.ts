import { describe, expect, it } from "vitest";
import { pathCrumbs, sizeBars } from "../apercuModel";

describe("sizeBars", () => {
  it("rapporte les tailles à la plus grande", () => {
    expect(sizeBars(1000, 400, 650)).toEqual({ source: 1, output: 0.4, worst: 0.65 });
  });
  it("ignore un pire cas inférieur à l'attendu et une sortie inconnue", () => {
    expect(sizeBars(1000, 400, 300)).toEqual({ source: 1, output: 0.4, worst: null });
    expect(sizeBars(1000, null)).toBeNull();
    expect(sizeBars(0, 10)).toBeNull();
  });
  it("élargit l'échelle quand la sortie dépasse la source", () => {
    expect(sizeBars(500, 1000)).toEqual({ source: 0.5, output: 1, worst: null });
  });
});

describe("pathCrumbs", () => {
  it("découpe les chemins Windows et POSIX", () => {
    expect(pathCrumbs("D:\\Anime\\Encoder")).toEqual(["D:", "Anime", "Encoder"]);
    expect(pathCrumbs("/mnt/a/")).toEqual(["mnt", "a"]);
  });
});
