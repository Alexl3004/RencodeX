import { describe, expect, it } from "vitest";
import { parseLastBatch } from "../encoding/lastBatch";

const ok = { paths: ["D:/a.mkv"], startedAt: 1, endedAt: 2, summary: { files: [], total_secs: 1 } };

describe("parseLastBatch", () => {
  it("relit un lot enregistré", () => {
    expect(parseLastBatch(JSON.stringify(ok))?.paths).toEqual(["D:/a.mkv"]);
  });
  it("ignore un enregistrement absent, illisible ou incomplet", () => {
    expect(parseLastBatch(null)).toBeNull();
    expect(parseLastBatch("{")).toBeNull();
    expect(parseLastBatch(JSON.stringify({ ...ok, endedAt: null }))).toBeNull();
    expect(parseLastBatch(JSON.stringify({ ...ok, summary: {} }))).toBeNull();
  });
});
