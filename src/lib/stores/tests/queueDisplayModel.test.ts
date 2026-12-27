import { describe, it, expect } from "vitest";
import {
  DEFAULT_QUEUE_DISPLAY,
  displayTokens,
  isDefaultQueueDisplay,
  sanitizeQueueDisplay,
} from "../app/queueDisplayModel";

describe("sanitizeQueueDisplay", () => {
  it("valeur absente ou corrompue → défaut complet", () => {
    expect(sanitizeQueueDisplay(null)).toEqual(DEFAULT_QUEUE_DISPLAY);
    expect(sanitizeQueueDisplay("x")).toEqual(DEFAULT_QUEUE_DISPLAY);
    expect(sanitizeQueueDisplay({ listThumb: "énorme", gridGap: 3, zebra: "oui" })).toEqual(DEFAULT_QUEUE_DISPLAY);
  });

  it("garde les champs valides, complète les autres", () => {
    const d = sanitizeQueueDisplay({ listCols: { size: false, inconnue: true }, listThumb: "poster", tileImage: "poster" });
    expect(d.listCols.size).toBe(false);
    expect(d.listCols.audio).toBe(true);
    expect("inconnue" in d.listCols).toBe(false);
    expect(d.listThumb).toBe("poster");
    expect(d.tileImage).toBe("poster");
    expect(d.subline).toEqual(DEFAULT_QUEUE_DISPLAY.subline);
  });

  it("ne modifie pas l'objet par défaut", () => {
    const d = sanitizeQueueDisplay({ listCols: { size: false } });
    d.listCols.audio = false;
    expect(DEFAULT_QUEUE_DISPLAY.listCols.audio).toBe(true);
  });
});

describe("displayTokens", () => {
  it("défaut → la miniature seulement", () => {
    expect(displayTokens(DEFAULT_QUEUE_DISPLAY)).toEqual(["thumb-capture"]);
    expect(isDefaultQueueDisplay(DEFAULT_QUEUE_DISPLAY)).toBe(true);
  });

  it("seuls les écarts au défaut donnent un jeton", () => {
    const d = sanitizeQueueDisplay({
      listCols: { size: false, duration: true },
      listThumb: "capture",
      zebra: true,
      listProgress: "fill",
      tileFields: { gain: false },
      tileImage: "poster",
      tileBadges: { duration: false, codec: true },
      gridGap: "loose",
    });
    expect(displayTokens(d)).toEqual([
      "col-duration-on", "col-size-off", "thumb-capture", "zebra", "prog-fill",
      "tile-gain-off", "tile-poster", "badge-duration-off", "badge-codec-on", "gap-loose",
    ]);
    expect(isDefaultQueueDisplay(d)).toBe(false);
  });
});
