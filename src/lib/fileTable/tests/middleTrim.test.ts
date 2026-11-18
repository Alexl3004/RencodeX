import { describe, expect, it } from "vitest";
import { splitMiddle } from "../middleTrim";

describe("splitMiddle", () => {
  it("coupe avant l'épisode", () => {
    expect(splitMiddle("Kannagi Crazy Shrine Maidens S01E03 VOSTFR H265 OPUS.mkv", "S01E03"))
      .toEqual({ head: "Kannagi Crazy Shrine Maidens ", tail: "S01E03 VOSTFR H265 OPUS.mkv" });
  });
  it("sans épisode : garde la fin du nom", () => {
    const r = splitMiddle("Un tres long titre de film sans episode 2160p.mkv");
    expect(r.head + r.tail).toBe("Un tres long titre de film sans episode 2160p.mkv");
    expect(r.tail).toBe(" episode 2160p.mkv");
  });
  it("nom court : rien à couper", () => {
    expect(splitMiddle("Film.mkv")).toEqual({ head: "Film.mkv", tail: "" });
  });
});
