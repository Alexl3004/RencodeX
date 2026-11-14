import { describe, it, expect } from "vitest";
import { donePaths, clearDoneMessage } from "#lib/fileTable/doneFiles";
import { describeActiveFilters } from "#lib/fileTable/activeFilters";

const f = (path: string, status: string) => ({ path, status }) as never;

describe("donePaths", () => {
  it("donePaths", () => {
    // keeps only done files, in order
    {
      expect(donePaths([f("a", "done"), f("b", "ready"), f("c", "error"), f("d", "done")])).toEqual(["a", "d"]);
    }
    // is empty when nothing is done (button hidden)
    {
      expect(donePaths([f("a", "ready"), f("b", "queued")])).toEqual([]);
      expect(donePaths([])).toEqual([]);
    }
  });
});

describe("clearDoneMessage", () => {
  it("agrees in number", () => {
    expect(clearDoneMessage(1)).toBe("1 fichier terminé retiré de la liste");
    expect(clearDoneMessage(3)).toBe("3 fichiers terminés retirés de la liste");
  });
});

describe("describeActiveFilters", () => {
  const l = { status: (s: string) => `S:${s}`, codec: (c: string) => `C:${c}`, resolution: (r: string) => `R:${r}`, preset: (p: string) => `P:${p}` };
  it("describeActiveFilters", () => {
    // returns nothing when no filter is active
    {
      expect(describeActiveFilters({ text: "  ", status: "all", codec: "all", resolution: "all", preset: "all" }, l)).toEqual([]);
    }
    // lists text, status, codec, resolution, preset in that order
    {
      expect(describeActiveFilters({ text: " naruto ", status: "done", codec: "hevc", resolution: "1080p", preset: "x" }, l))
        .toEqual(["« naruto »", "S:done", "C:hevc", "R:1080p", "P:x"]);
    }
  });
});
