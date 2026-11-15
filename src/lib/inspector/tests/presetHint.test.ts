import { describe, expect, it } from "vitest";
import { presetHint } from "../presetHint";

describe("presetHint", () => {
  it("résume codec et CRF, ou « Copie » sans réencodage", () => {
    expect(presetHint({ videoMode: "encode", videoCodec: "hevc", crf: 22 })).toBe("H.265 · CRF 22");
    expect(presetHint({ videoMode: "encode", videoCodec: "h264", crf: 18 })).toBe("H.264 · CRF 18");
    // codec absent (anciens préréglages) : HEVC
    expect(presetHint({ videoMode: "encode", crf: 24 })).toBe("H.265 · CRF 24");
    expect(presetHint({ videoMode: "copy", videoCodec: "hevc", crf: 22 })).toBe("Copie");
  });
});
