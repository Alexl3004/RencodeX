import { describe, it, expect } from "vitest";
import { defaultTablePrefs, sanitizeTablePrefs } from "#lib/fileTable/tablePrefs";

describe("tablePrefs (tri seul)", () => {
  it("accepte les nouvelles clés de tri", () => {
    expect(sanitizeTablePrefs({ sort: { key: "codec", dir: "desc" } }).sort).toEqual({ key: "codec", dir: "desc" });
    expect(sanitizeTablePrefs({ sort: { key: "mediaKind", dir: "asc" } }).sort.key).toBe("mediaKind");
  });
  it("anciennes clés (duration, preset) → pas de tri", () => {
    expect(sanitizeTablePrefs({ sort: { key: "duration", dir: "asc" } })).toEqual(defaultTablePrefs());
    expect(sanitizeTablePrefs({ sort: { key: "preset", dir: "asc" } })).toEqual(defaultTablePrefs());
  });
  it("ancien format avec largeurs en % : ignorées", () => {
    const p = sanitizeTablePrefs({ sort: { key: "size", dir: "asc" }, colWidths: { name: 40 }, colNameWidth: 50 });
    expect(p).toEqual({ sort: { key: "size", dir: "asc" } });
  });
});
