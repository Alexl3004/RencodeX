import { describe, expect, it } from "vitest";
import { contradictedResolution, withDetectedResolution } from "../naming";
import type { CleanedName, StreamInfo } from "../types";

const v = (width: number, height: number) => [{ codec_type: "video", width, height }] as unknown as StreamInfo[];

describe("résolution annoncée par le nom et vidéo mesurée (ALE-156)", () => {
  it.each([["1080P", 1280, 720, "720p"], ["2160p", 1920, 1080, "1080p"], ["4K", 1920, 804, "1080p"], ["1080p", 640, 480, "480p"], ["720p", 1920, 1080, "1080p"]])(
    "%s pour %i×%i : la vidéo est en %s", (name, w, h, real) => { expect(contradictedResolution(name, v(w, h))).toBe(real); });
  it.each([["1080p", 1920, 800], ["1080p", 1440, 1080], ["720p", 1280, 528], ["2160p", 3840, 1600], ["1440p", 2560, 1440], ["360p", 640, 360], ["576p", 720, 576], ["Mon film", 1280, 720], ["1080p", 0, 0]])(
    "%s pour %i×%i : rien à corriger", (name, w, h) => { expect(contradictedResolution(name, v(w, h))).toBe(""); });
  it("corrige le nom de sortie", () => {
    const c = { title: "Serie Test", resolution: "1080p" } as CleanedName;
    expect(withDetectedResolution(c, v(1280, 720)).resolution).toBe("720p");
    expect(withDetectedResolution(c, v(1920, 800))).toBe(c);
  });
});
