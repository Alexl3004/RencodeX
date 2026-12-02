import { describe, expect, it, vi } from "vitest";
import { codecsToTest, failureCause, preflightNvenc, type NvencTestFn } from "../nvencPreflight";
import type { EncodeJob } from "../../types";

const job = (video_mode: "encode" | "copy", video_codec: "hevc" | "h264" = "hevc") => ({ video_mode, video_codec }) as EncodeJob;
const ok = (durationMs = 900) => ({ result: { ok: true, durationMs, hint: null, detail: "" }, error: null });
const ko = (hint: string | null, detail = "") => ({ result: { ok: false, durationMs: 300, hint, detail }, error: null });

describe("codecsToTest", () => {
  it("teste chaque codec réencodé une fois, HEVC d'abord, sans les copies ni les codecs déjà validés", () => {
    const jobs = [job("encode", "h264"), job("copy", "hevc"), job("encode", "hevc"), job("encode", "h264")];
    expect(codecsToTest(jobs, () => false)).toEqual(["hevc", "h264"]);
    expect(codecsToTest(jobs, (c) => c === "hevc")).toEqual(["h264"]);
    expect(codecsToTest([job("copy")], () => false)).toEqual([]);
  });
});

describe("failureCause", () => {
  it("prend le conseil du backend, sinon explique la sortie FFmpeg", () => {
    expect(failureCause(ko("Mettez à jour le pilote.").result)).toBe("Mettez à jour le pilote.");
    expect(failureCause(ko(null, "No NVENC capable devices found").result)).toMatch(/Aucun GPU NVIDIA/);
    expect(failureCause(ko(null, "  ").result)).toMatch(/aucun détail/);
  });
});

describe("preflightNvenc", () => {
  const log = vi.fn();
  const never = () => false;

  it("laisse démarrer quand le test réussit, sans rien demander", async () => {
    const ask = vi.fn();
    const test: NvencTestFn = vi.fn(async () => ok());
    expect(await preflightNvenc([job("encode")], log, test, ask, never)).toBe(true);
    expect(test).toHaveBeenCalledWith("hevc");
    expect(ask).not.toHaveBeenCalled();
  });

  it("ne teste pas un lot sans réencodage ni un codec déjà validé dans la session", async () => {
    const test: NvencTestFn = vi.fn(async () => ok());
    expect(await preflightNvenc([job("copy")], log, test, vi.fn(), never)).toBe(true);
    expect(await preflightNvenc([job("encode")], log, test, vi.fn(), () => true)).toBe(true);
    expect(test).not.toHaveBeenCalled();
  });

  it("en cas d'échec, demande « Lancer quand même » avec la cause, et respecte la réponse", async () => {
    const test: NvencTestFn = async () => ko("Installez le pilote NVIDIA.");
    const no = vi.fn(async (_message: string, _title: string) => false);
    expect(await preflightNvenc([job("encode")], log, test, no, never)).toBe(false);
    expect(no.mock.calls[0][0]).toMatch(/hevc_nvenc[\s\S]*Installez le pilote NVIDIA/);
    expect(await preflightNvenc([job("encode")], log, test, async () => true, never)).toBe(true);
  });

  it("ne bloque jamais sur une erreur technique du test ou du dialogue", async () => {
    const ask = vi.fn();
    expect(await preflightNvenc([job("encode")], log, async () => ({ result: null, error: "FFmpeg introuvable" }), ask, never)).toBe(true);
    expect(await preflightNvenc([job("encode")], log, async () => { throw new Error("boom"); }, ask, never)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    const broken = async () => { throw new Error("dialog:allow-ask absent"); };
    expect(await preflightNvenc([job("encode")], log, async () => ko("x"), broken, never)).toBe(true);
  });
});
