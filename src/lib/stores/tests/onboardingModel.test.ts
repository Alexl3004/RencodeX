import { describe, it, expect } from "vitest";
import {
  ONBOARDING_STEP_DEFS, ONBOARDING_STEP_COUNT, ONBOARDING_LANGS,
  clampStep, stepId, isLastStep, progressPercent,
  toggleLang, moveLang, sanitizeLangs, summarize,
  OTHER_SETTINGS, otherSettingsCount, presetTagline, isRecommendedPreset,
  type OnboardingSummaryInput,
} from "../app/onboardingModel";

describe("étapes", () => {
  it("7 étapes, de la bienvenue au récapitulatif, FFmpeg en 2e position", () => {
    expect(ONBOARDING_STEP_COUNT).toBe(7);
    expect(ONBOARDING_STEP_DEFS.map((s) => s.id)).toEqual(
      ["welcome", "ffmpeg", "output", "preset", "languages", "appearance", "done"],
    );
  });

  it("identifiants et libellés uniques", () => {
    expect(new Set(ONBOARDING_STEP_DEFS.map((s) => s.id)).size).toBe(ONBOARDING_STEP_COUNT);
    expect(new Set(ONBOARDING_STEP_DEFS.map((s) => s.label)).size).toBe(ONBOARDING_STEP_COUNT);
  });

  it("clampStep borne l'index et tolère les valeurs invalides", () => {
    expect(clampStep(-3)).toBe(0);
    expect(clampStep(99)).toBe(ONBOARDING_STEP_COUNT - 1);
    expect(clampStep(2.9)).toBe(2);
    expect(clampStep(NaN)).toBe(0);
    expect(clampStep(Infinity)).toBe(0);
  });

  it("stepId / isLastStep / progressPercent", () => {
    expect(stepId(0)).toBe("welcome");
    expect(stepId(1)).toBe("ffmpeg");
    expect(stepId(100)).toBe("done");
    expect(isLastStep(5)).toBe(false);
    expect(isLastStep(6)).toBe(true);
    expect(progressPercent(0)).toBe(0);
    expect(progressPercent(3)).toBe(50);
    expect(progressPercent(6)).toBe(100);
  });

  it("seule l'étape FFmpeg n'est pas marquée facultative", () => {
    expect(ONBOARDING_STEP_DEFS.filter((s) => !s.optional).map((s) => s.id)).toEqual(["ffmpeg"]);
  });
});

describe("langues", () => {
  it("toggleLang ajoute en fin puis retire, sans muter l'entrée", () => {
    const base = ["fre", "eng"];
    expect(toggleLang(base, "jpn")).toEqual(["fre", "eng", "jpn"]);
    expect(toggleLang(base, "fre")).toEqual(["eng"]);
    expect(base).toEqual(["fre", "eng"]);
  });

  it("moveLang échange avec le voisin", () => {
    expect(moveLang(["fre", "eng", "jpn"], "jpn", -1)).toEqual(["fre", "jpn", "eng"]);
    expect(moveLang(["fre", "eng", "jpn"], "fre", 1)).toEqual(["eng", "fre", "jpn"]);
  });

  it("moveLang : bords et code absent → liste inchangée (copie)", () => {
    const l = ["fre", "eng"];
    expect(moveLang(l, "fre", -1)).toEqual(l);
    expect(moveLang(l, "eng", 1)).toEqual(l);
    expect(moveLang(l, "kor", 1)).toEqual(l);
    expect(moveLang(l, "fre", -1)).not.toBe(l);
  });

  it("sanitizeLangs retire inconnus et doublons, garde l'ordre", () => {
    expect(sanitizeLangs(["jpn", "xxx", "fre", "jpn", "und"])).toEqual(["jpn", "fre"]);
    expect(sanitizeLangs([])).toEqual([]);
  });

  it("les langues proposées sont uniques et sans « und »", () => {
    expect(new Set(ONBOARDING_LANGS).size).toBe(ONBOARDING_LANGS.length);
    expect(ONBOARDING_LANGS).not.toContain("und");
  });
});

describe("summarize", () => {
  const base: OnboardingSummaryInput = {
    ffmpegReady: true, ffmpegVersion: "7.1", outputDir: "C:\\Videos", customOutputDir: true,
    presetLabel: "Haute qualité", audioLangs: ["fre", "eng"], subLangs: ["fre"],
    themeLabel: "Midnight", dark: true,
  };
  const names: Record<string, string> = { fre: "Français", eng: "Anglais" };
  const nameOf = (c: string) => names[c] ?? c;

  it("renvoie les 5 lignes dans l'ordre", () => {
    expect(summarize(base, nameOf).map((r) => r.key)).toEqual(
      ["ffmpeg", "output", "preset", "languages", "appearance"],
    );
  });

  it("configuration complète : tout est « ok »", () => {
    const rows = summarize(base, nameOf);
    expect(rows.every((r) => r.status === "ok")).toBe(true);
    expect(rows[0].value).toBe("Prêt (v7.1)");
    expect(rows[3].value).toBe("Audio : Français › Anglais · Sous-titres : Français");
    expect(rows[4].value).toBe("Midnight · sombre");
  });

  it("FFmpeg absent → avertissement", () => {
    const r = summarize({ ...base, ffmpegReady: false }, nameOf)[0];
    expect(r.status).toBe("warn");
    expect(r.value).toBe("Non configuré");
  });

  it("version FFmpeg inconnue → « Prêt » seul", () => {
    expect(summarize({ ...base, ffmpegVersion: null }, nameOf)[0].value).toBe("Prêt");
  });

  it("dossier Téléchargements et préréglage d'usine → « default »", () => {
    const rows = summarize({ ...base, customOutputDir: false, presetLabel: null }, nameOf);
    expect(rows[1].status).toBe("default");
    expect(rows[2].status).toBe("default");
    expect(rows[2].value).toContain("Équilibré");
  });

  it("aucune langue → « aucune » ; thème clair", () => {
    const rows = summarize({ ...base, audioLangs: [], subLangs: [], dark: false }, nameOf);
    expect(rows[3].value).toBe("Audio : aucune · Sous-titres : aucune");
    expect(rows[4].value).toBe("Midnight · clair");
  });

  it("dossier de sortie vide → tiret", () => {
    expect(summarize({ ...base, outputDir: "" }, nameOf)[1].value).toBe("—");
  });
});

describe("autres réglages", () => {
  const all = OTHER_SETTINGS.flatMap((g) => g.items);

  it("clés uniques et champs renseignés", () => {
    expect(new Set(all.map((i) => i.key)).size).toBe(all.length);
    for (const i of all) {
      expect(i.label && i.where && i.desc).toBeTruthy();
    }
  });

  it("couvre template et exclusions, regroupés par onglet", () => {
    expect(OTHER_SETTINGS.map((g) => g.title)).toEqual(["Nommage", "Encodage", "Paramètres"]);
    const keys = all.map((i) => i.key);
    expect(keys).toContain("template");
    expect(keys).toContain("exclusions");
  });

  it("otherSettingsCount compte tous les réglages", () => {
    expect(otherSettingsCount()).toBe(all.length);
    expect(otherSettingsCount([])).toBe(0);
  });
});

describe("langage courant", () => {
  it("chaque étape a une phrase d'aide non vide", () => {
    for (const s of ONBOARDING_STEP_DEFS) expect(s.hint.trim().length).toBeGreaterThan(0);
  });

  it("les étapes facultatives le disent dans leur aide (sauf bienvenue, terminé)", () => {
    for (const id of ["output", "preset", "languages", "appearance"])
      expect(ONBOARDING_STEP_DEFS.find((s) => s.id === id)!.hint).toMatch(/^Facultatif/);
  });

  it("presetTagline : texte maison pour les préréglages intégrés, sinon repli", () => {
    expect(presetTagline("fast", "x")).not.toBe("x");
    expect(presetTagline("perso-42", "Mon réglage")).toBe("Mon réglage");
  });

  it("seul « Équilibré » est recommandé", () => {
    expect(isRecommendedPreset("balanced")).toBe(true);
    expect(["fast", "quality", "archive", "remux", "remux_audio", "perso"].some(isRecommendedPreset)).toBe(false);
  });

  it("aucun jargon technique dans les aides d'étape", () => {
    for (const s of ONBOARDING_STEP_DEFS) expect(s.hint).not.toMatch(/NVENC|CQ|SHA|ffprobe/i);
  });
});
