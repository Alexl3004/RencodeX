import { describe, it, expect, vi, beforeEach } from "vitest";

const calls: { cmd: string; args: any }[] = [];
const handlers: Record<string, (e: { payload: any }) => void> = {};
let probeImpl: () => any;

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: any) => {
    calls.push({ cmd, args });
    switch (cmd) {
      case "probe_playback": return Promise.resolve(probeImpl());
      case "allow_asset_once": return Promise.resolve(`http://asset.localhost/${encodeURIComponent(args.path)}`);
      default: return Promise.resolve(undefined);
    }
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn((name: string, cb: (e: { payload: any }) => void) => { handlers[name] = cb; return Promise.resolve(() => {}); }),
}));

const h264 = () => ({ video_codec: "h264", audio_codecs: ["aac"], audio_tracks: [{ index: 0, codec: "aac", language: "jpn", channels: 2, bits: null }], container: "matroska,webm", duration: 1440, start_time: 0, has_audio: true });
const hevc = (start = 0) => ({ ...h264(), video_codec: "hevc", audio_codecs: ["ac3"], start_time: start });
const extracts = [
  { index: 0, path: "C:\\c\\extract_0.mp4", t_start_ms: 0, duration_ms: 150_000 },
  { index: 1, path: "C:\\c\\extract_1.mp4", t_start_ms: 645_000, duration_ms: 150_000 },
  { index: 2, path: "C:\\c\\extract_2.mp4", t_start_ms: 1_290_000, duration_ms: 150_000 },
];
const flush = () => new Promise((r) => setTimeout(r, 0));
const cmds = () => calls.map((c) => c.cmd);

let create: typeof import("../videoStore.svelte").createVideoStore;
beforeEach(async () => {
  calls.length = 0;
  for (const k of Object.keys(handlers)) delete handlers[k];
  probeImpl = h264;
  ({ createVideoStore: create } = await import("../videoStore.svelte"));
});

describe("videoStore", () => {
  it("lecture directe : probe → allow_asset_once → src, aucun proxy", async () => {
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    expect(v.mode).toBe("direct");
    expect(v.src).toContain("asset.localhost");
    expect(cmds()).not.toContain("start_proxy_generation");
  });

  it("startProxy : appelle start_proxy_generation, état generating", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    expect(v.mode).toBe("proxy");
    expect(v.proxyState).toBe("generating");
    expect(calls.find((c) => c.cmd === "start_proxy_generation")?.args).toMatchObject({ path: "C:\\v\\a.mkv", audioIndex: 0 });
  });

  it("proxy-progress est exposé, proxy-done → ready et premier extrait autorisé", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    handlers["proxy-progress"]({ payload: { phase: "extract", extract_index: 1, percent: 40 } });
    expect(v.progress?.percent).toBe(40);
    handlers["proxy-done"]({ payload: { extracts } });
    await flush();
    expect(v.proxyState).toBe("ready");
    expect(v.extracts).toHaveLength(3);
    expect(v.src).toContain(encodeURIComponent("C:\\c\\extract_0.mp4"));
  });

  it("switchToExtract change l'index courant et relâche l'extrait précédent", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    handlers["proxy-done"]({ payload: { extracts } });
    await flush();
    await v.switchToExtract(2, 1000);
    expect(v.currentExtractIndex).toBe(2);
    expect(v.seekTarget?.sec).toBe(1);
    expect(calls.some((c) => c.cmd === "release_asset" && c.args.path === "C:\\c\\extract_0.mp4")).toBe(true);
  });

  it("proxy-error → état error avec le message", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    handlers["proxy-error"]({ payload: { message: "ffmpeg a échoué" } });
    expect(v.proxyState).toBe("error");
    expect(v.error).toBe("ffmpeg a échoué");
  });

  it("cancelProxy appelle cancel_proxy_generation", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    await v.cancelProxy();
    expect(cmds()).toContain("cancel_proxy_generation");
    expect(v.proxyState).toBe("idle");
  });

  it("reportFrame : temps réel = T_start + start_time + position (proxy, start_time 0,5 s)", async () => {
    probeImpl = () => hevc(0.5);
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    handlers["proxy-done"]({ payload: { extracts } });
    await flush();
    await v.switchToExtract(1, 0);
    expect(v.reportFrame(12.345)).toBe(657_845);
    expect(v.currentTimeMs).toBe(657_845);
  });

  it("seekReal en proxy saute vers l'extrait contenant le temps, ou le plus proche avec un avertissement", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    handlers["proxy-done"]({ payload: { extracts } });
    await flush();
    await v.seekReal(700_000);
    expect(v.currentExtractIndex).toBe(1);
    expect(v.notice).toBeNull();
    await v.seekReal(300_000);
    expect(v.notice).toMatch(/extrait/);
  });

  it("échec de la lecture directe → repli sur le proxy avec message", async () => {
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    await v.onMediaError();
    expect(v.mode).toBe("proxy");
    expect(v.notice).toMatch(/lecture directe/i);
    expect(cmds()).toContain("start_proxy_generation");
  });

  it("changeAudioTrack régénère le proxy pour la nouvelle piste", async () => {
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    await v.changeAudioTrack(1);
    expect(v.mode).toBe("proxy");
    expect(calls.filter((c) => c.cmd === "start_proxy_generation").at(-1)?.args.audioIndex).toBe(1);
  });

  it("close : annule le proxy en cours et relâche les assets", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    await v.close();
    expect(cmds()).toContain("cancel_proxy_generation");
    expect(v.status).toBe("idle");
    expect(v.src).toBeNull();
  });

  it("un événement d'une session fermée est ignoré (epoch)", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    await v.close();
    handlers["proxy-error"]({ payload: { message: "tard" } });
    expect(v.error).toBeNull();
  });
});

describe("videoStore — proxy progressif", () => {
  it("proxy-extract : le premier extrait lance la lecture AVANT proxy-done", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    expect(v.proxyState).toBe("generating");
    handlers["proxy-extract"]({ payload: { extract: extracts[0], expected: 3 } });
    await flush();
    expect(v.proxyState).toBe("ready");
    expect(v.src).toContain(encodeURIComponent("C:\\c\\extract_0.mp4"));
    expect(v.backgroundBusy).toBe(true);
    expect(v.expected).toBe(3);
    expect(v.extracts).toHaveLength(1);
  });

  it("un extrait suivant n'interrompt pas la lecture en cours", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    handlers["proxy-extract"]({ payload: { extract: extracts[0], expected: 3 } });
    await flush();
    const before = v.src;
    handlers["proxy-extract"]({ payload: { extract: extracts[2], expected: 3 } });
    handlers["proxy-extract"]({ payload: { extract: extracts[1], expected: 3 } });
    await flush();
    expect(v.src).toBe(before);
    expect(v.extracts.map((e) => e.index)).toEqual([0, 1, 2]);
  });

  it("deux extraits qui arrivent d'un coup : un seul chargé dans le lecteur", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    handlers["proxy-extract"]({ payload: { extract: extracts[1], expected: 3 } });
    handlers["proxy-extract"]({ payload: { extract: extracts[0], expected: 3 } });
    await flush();
    expect(calls.filter((c) => c.cmd === "allow_asset_once" && c.args.path.includes("extract_")).length).toBe(1);
  });

  it("proxy-done après les extraits : génération terminée, lecture intacte", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    handlers["proxy-extract"]({ payload: { extract: extracts[0], expected: 3 } });
    await flush();
    const before = v.src;
    handlers["proxy-done"]({ payload: { extracts, expected: 3 } });
    await flush();
    expect(v.backgroundBusy).toBe(false);
    expect(v.src).toBe(before);
    expect(v.notice).toBeNull();
  });

  it("proxy-done partiel : avertissement, extraits disponibles conservés", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    handlers["proxy-done"]({ payload: { extracts: [extracts[0], extracts[2]], expected: 3 } });
    await flush();
    expect(v.extracts).toHaveLength(2);
    expect(v.notice).toMatch(/n'ont pas pu être générés/);
  });

  it("seekReal vers un extrait pas encore prêt : message dédié", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    handlers["proxy-extract"]({ payload: { extract: extracts[0], expected: 3 } });
    await flush();
    await v.seekReal(700_000);
    expect(v.notice).toMatch(/en préparation/);
  });

  it("la durée de la sonde est transmise au Rust (pas de second ffprobe)", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    expect(calls.find((c) => c.cmd === "start_proxy_generation")?.args.durationSecs).toBe(1440);
  });

  it("close pendant la préparation d'arrière-plan : génération annulée", async () => {
    probeImpl = () => hevc();
    const v = create();
    await v.open("C:\\v\\a.mkv", () => true);
    handlers["proxy-extract"]({ payload: { extract: extracts[0], expected: 3 } });
    await flush();
    calls.length = 0;
    await v.close();
    expect(cmds()).toContain("cancel_proxy_generation");
  });
});
