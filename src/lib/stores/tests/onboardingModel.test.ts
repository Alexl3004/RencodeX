import { describe, expect, it } from "vitest";
import { ALL_LANGS } from "../encoding/allLangs";
import { TEMPLATE_PRESETS } from "../app/namingMenuModel";
import {
  detectKind, folderTitle, furthest, gpuView, isReached, keptChoices, langsNote, langsToSave, neighbour, readLangs, stepsFor, summarize, toggleLang,
  type GpuInput, type OnboardingSummaryInput,
} from "../app/onboardingModel";

const templates = (id: string) => TEMPLATE_PRESETS.find((p) => p.id === id)!.templates;

describe("quitter en cours de route (ALE-150)", () => {
  it("garde les étapes vues, pas les autres", () => {
    expect(keptChoices("pc", "library")).toEqual({ videos: false, preset: false, langs: false, look: false });
    expect(keptChoices("videos", "library")).toEqual({ videos: true, preset: false, langs: false, look: false });
    expect(keptChoices("preset", "library")).toMatchObject({ preset: true, langs: false });
    expect(keptChoices("done", "library")).toEqual({ videos: true, preset: true, langs: true, look: true });
  });
  it("des vidéos personnelles gardent toutes les langues, sans étape Langues", () => {
    expect(keptChoices("videos", "personal").langs).toBe(true);
    expect(keptChoices("pc", "personal").langs).toBe(false);
  });
});

describe("étapes", () => {
  it("les vidéos personnelles sautent les langues, dans les deux sens", () => {
    expect(stepsFor("library")).toHaveLength(6);
    const steps = stepsFor("personal");
    expect(steps).toHaveLength(5);
    expect(neighbour(steps, "preset", 1)).toBe("appearance");
    expect(neighbour(steps, "appearance", -1)).toBe("preset");
  });
  it("reste borné, et une étape disparue mène à ses voisines", () => {
    const steps = stepsFor("personal");
    expect(neighbour(steps, "pc", -1)).toBe("pc");
    expect(neighbour(steps, "done", 1)).toBe("done");
    expect(neighbour(steps, "languages", 1)).toBe("appearance");
    expect(neighbour(steps, "languages", -1)).toBe("preset");
  });
  it("on ne revient que sur une étape déjà vue", () => {
    expect(furthest("preset", "videos")).toBe("preset");
    expect(isReached("videos", "preset")).toBe(true);
    expect(isReached("done", "preset")).toBe(false);
  });
});

describe("type de vidéos", () => {
  it("reconnaît les deux choix, et ne prend rien d'autre pour l'un d'eux", () => {
    expect(detectKind(templates("full"), "mkv", ["fre"], ["fre"])).toBe("library");
    expect(detectKind(templates("original"), "mp4", [ALL_LANGS], [ALL_LANGS])).toBe("personal");
    expect(detectKind(templates("original"), "mp4", ["fre"], [ALL_LANGS])).toBe("current");
    expect(detectKind(templates("full"), "mp4", ["fre"], [])).toBe("current");
    expect(detectKind({ ...templates("full"), anime: "{title}" }, "mkv", ["fre"], [])).toBe("current");
  });
});

describe("langues", () => {
  it("garde une langue hors des dix proposées", () => {
    expect(readLangs(["fre", "dan"], ["fre"])).toEqual({ mode: "mine", audio: ["fre", "dan"], subs: ["fre"] });
    expect(readLangs([ALL_LANGS], [ALL_LANGS]).mode).toBe("all");
    expect(readLangs([ALL_LANGS], ["fre"]).mode).toBe("mine");
  });
  it("écrit « toutes » pour des vidéos personnelles, « Tout garder » ou aucune voix choisie", () => {
    expect(langsToSave("personal", "mine", ["fre"], ["fre"])).toEqual({ audio: [ALL_LANGS], subs: [ALL_LANGS] });
    expect(langsToSave("library", "all", ["fre"], [])).toEqual({ audio: [ALL_LANGS], subs: [ALL_LANGS] });
    expect(langsToSave("library", "mine", [], [])).toEqual({ audio: [ALL_LANGS], subs: [] });
    expect(langsToSave("library", "mine", ["fre"], ["eng"])).toEqual({ audio: ["fre"], subs: ["eng"] });
  });
  it("une langue précise remplace « toutes »", () => {
    expect(toggleLang([ALL_LANGS], "fre")).toEqual(["fre"]);
    expect(toggleLang(["fre", "eng"], "fre")).toEqual(["eng"]);
  });
  it("la note dit ce qui sera vraiment fait", () => {
    expect(langsNote(["fre"], ["fre"], true)).toContain("toutes ses pistes sont gardées");
    expect(langsNote(["fre"], [], true)).toContain("aucun sous-titre n'est gardé");
    expect(langsNote(["fre"], ["fre"], false)).toContain("sont retirés");
    expect(langsNote([], ["fre"], true)).toContain("toutes les voix sont gardées");
  });
});

describe("carte graphique", () => {
  const none = { ok: null, cause: null };
  const base: GpuInput = { ffmpegReady: true, encoding: false, testing: false, hevc: none, h264: none };
  const ok = { ok: true, cause: null };
  const ko = { ok: false, cause: "Pilote trop ancien" };
  it("attend FFmpeg, puis le test", () => {
    expect(gpuView({ ...base, ffmpegReady: false, hevc: ok, h264: ok }).status).toBe("waiting");
    expect(gpuView({ ...base, testing: true }).status).toBe("testing");
    expect(gpuView(base).status).toBe("waiting");
  });
  it("n'annonce un blocage que si aucun format ne passe", () => {
    expect(gpuView({ ...base, hevc: ok, h264: ok })).toMatchObject({ status: "ok", blocked: false });
    expect(gpuView({ ...base, hevc: ok, h264: ko })).toMatchObject({ status: "ok", blocked: false });
    expect(gpuView({ ...base, hevc: ko, h264: ok })).toMatchObject({ status: "warn", blocked: false });
    expect(gpuView({ ...base, hevc: ko, h264: ko })).toMatchObject({ status: "warn", blocked: true, detail: "Pilote trop ancien" });
  });
  it("un test impossible n'accuse pas la carte", () => {
    const v = gpuView({ ...base, hevc: { ok: null, cause: "FFmpeg introuvable" }, h264: { ok: null, cause: "FFmpeg introuvable" } });
    expect(v.blocked).toBe(false);
    expect(v.title).toContain("n'a pas pu être testée");
  });
});

describe("dossier et résumé", () => {
  it("nomme le dossier", () => {
    expect(folderTitle("C:\\Users\\moi\\Downloads\\", "c:\\users\\moi\\downloads")).toBe("Téléchargements");
    expect(folderTitle("D:\\Vidéos\\Finies", null)).toBe("Finies");
    expect(folderTitle("D:\\", null)).toBe("D:");
  });
  const input: OnboardingSummaryInput = {
    kind: "library", container: "mp4", outputDir: "D:\\Finies", presetLabel: "Équilibré", langMode: "mine",
    audioLangs: ["fre"], subLangs: [], themeLabel: "Minimal Neutral", modeLabel: "sombre",
  };
  it("montre le format choisi, pas celui en place, et chaque ligne mène à son étape", () => {
    const rows = summarize(input);
    expect(rows).toHaveLength(5);
    expect(rows[0].value).toBe("Films, séries, animés · MKV");
    expect(rows[3].value).toBe("Voix : fre · Sous-titres : aucun");
    for (const r of rows) expect(stepsFor("library")).toContain(r.step);
  });
  it("ne parle pas de langues pour des vidéos personnelles", () => {
    expect(summarize({ ...input, kind: "personal" }).map((r) => r.label)).not.toContain("Langues");
    expect(summarize({ ...input, kind: "current" })[0].value).toContain("MP4");
  });
});
