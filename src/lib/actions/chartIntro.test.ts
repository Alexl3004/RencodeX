import { describe, expect, it } from "vitest";
import { resetChartIntro, takeChartIntro } from "./chartIntro";

describe("chartIntro", () => {
  it("joue une fois par clé jusqu'à la prochaine ouverture", () => {
    resetChartIntro();
    expect(takeChartIntro("cum")).toBe(true);
    expect(takeChartIntro("cum")).toBe(false);
    expect(takeChartIntro("hist")).toBe(true);
    resetChartIntro();
    expect(takeChartIntro("cum")).toBe(true);
  });
});
