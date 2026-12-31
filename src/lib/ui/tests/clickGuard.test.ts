import { describe, expect, it } from "vitest";
import { DOUBLE_CLICK_MS, isStrayClick } from "../clickGuard";

describe("isStrayClick", () => {
  it("écarte la fin d'un double-clic, pas un clic voulu", () => {
    expect(isStrayClick(1000, 1120)).toBe(true);
    expect(isStrayClick(1000, 1500)).toBe(true);
    expect(isStrayClick(1000, 1000 + DOUBLE_CLICK_MS)).toBe(false);
  });
});
