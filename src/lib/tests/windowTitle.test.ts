import { describe, expect, it } from "vitest";
import { shortRemaining, windowTitle } from "#lib/taskbarModel";

describe("shortRemaining", () => {
  it("formats minutes and hours, null when unknown", () => {
    expect(shortRemaining(0)).toBeNull();
    expect(shortRemaining(Number.NaN)).toBeNull();
    expect(shortRemaining(30)).toBe("< 1 min");
    expect(shortRemaining(61)).toBe("2 min");
    expect(shortRemaining(12 * 60)).toBe("12 min");
    expect(shortRemaining(65 * 60)).toBe("1 h 05");
  });
});

describe("windowTitle", () => {
  it("shows percent and time left while encoding", () => {
    expect(windowTitle({ state: { status: "normal", progress: 42 }, encoding: true, remainingSecs: 720 }))
      .toBe("42 % · 12 min — RenCodeX");
  });
  it("drops the time when unknown", () => {
    expect(windowTitle({ state: { status: "normal", progress: 3 }, encoding: true, remainingSecs: 0 }))
      .toBe("3 % — RenCodeX");
  });
  it("paused, starting and extraction states", () => {
    expect(windowTitle({ state: { status: "paused", progress: 42 }, encoding: true, remainingSecs: 720 }))
      .toBe("En pause · 42 % — RenCodeX");
    expect(windowTitle({ state: { status: "indeterminate" }, encoding: true, remainingSecs: 0 }))
      .toBe("Démarrage… — RenCodeX");
    expect(windowTitle({ state: { status: "normal", progress: 10 }, encoding: false, remainingSecs: 0 }))
      .toBe("Extraction · 10 % — RenCodeX");
  });
  it("the open review wins over the starting state", () => {
    expect(windowTitle({ state: { status: "indeterminate" }, encoding: true, remainingSecs: 0, review: true }))
      .toBe("Revue du lot — RenCodeX");
  });
  it("idle is the plain app name", () => {
    expect(windowTitle({ state: { status: "none" }, encoding: false, remainingSecs: 0 })).toBe("RenCodeX");
  });
});
