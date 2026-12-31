import { describe, it, expect } from "vitest";
import { applySeFormat, definitionLabel, definitionOfStreams, hasQualityHint, withDetectedResolution } from "../naming";
import { computeFileOutputName } from "../files/outputName";
import { prefs } from "../prefs/prefs.store.svelte";
import type { AppFile, CleanedName, StreamInfo } from "../types";

// Nom source sans qualité (« Candy S01E01 - L'anniversaire de Candy VF.mp4 ») : la définition détectée
// de la vidéo complète le tag `{resolution}` ; une qualité déjà présente n'est jamais dupliquée.

function cleaned(overrides: Partial<CleanedName> = {}): CleanedName {
  return {
    title: "Candy", year: "", season_episode: "S01E01", edition: "", resolution: "",
    source: "", hdr: "", provider: "", audio_tags: "", suggested: "", ...overrides,
  };
}

function video(width: number, height: number): StreamInfo {
  return { index: 0, codec_type: "video", codec_name: "h264", language: "und", width, height };
}
const audio: StreamInfo = { index: 1, codec_type: "audio", codec_name: "aac", language: "fre" };

describe("definitionLabel", () => {
  it("classe la taille dans une définition usuelle", () => {
    expect(definitionLabel(640, 480)).toBe("480p");
    expect(definitionLabel(1920, 1080)).toBe("1080p");
    expect(definitionLabel(3840, 2160)).toBe("2160p");
    expect(definitionLabel(1920, 800)).toBe("1080p");   // largeur 1920 recadrée
    expect(definitionLabel(1280, 720)).toBe("720p");
    expect(definitionLabel(720, 576)).toBe("576p");     // PAL
    expect(definitionLabel(720, 480)).toBe("480p");     // NTSC
  });

  it("vide si la taille est inconnue", () => {
    expect(definitionLabel()).toBe("");
    expect(definitionLabel(0, 0)).toBe("");
    expect(definitionOfStreams([audio])).toBe("");
    expect(definitionOfStreams([audio, video(640, 480)])).toBe("480p");
  });
});

describe("hasQualityHint", () => {
  it("repère une qualité déjà présente", () => {
    for (const t of ["Film 480p", "Film 720P", "Film 1080p", "Film 2160p", "Film 4K", "Film UHD", "Film FHD", "Film.1080i", "Film [576p]", "Film 8k"]) {
      expect(hasQualityHint(t), t).toBe(true);
    }
  });

  it("ignore les titres sans qualité", () => {
    for (const t of ["Candy", "Candy S01E480", "Blade Runner 2049", "Les 4 Fantastiques", "Ma vie en 4Kids", "Akira"]) {
      expect(hasQualityHint(t), t).toBe(false);
    }
  });
});

describe("withDetectedResolution", () => {
  it("complète la résolution vide avec la définition détectée", () => {
    expect(withDetectedResolution(cleaned(), [video(640, 480), audio]).resolution).toBe("480p");
  });

  it("ne touche à rien si le nom source donne déjà une qualité", () => {
    const c = cleaned({ resolution: "720p" });
    expect(withDetectedResolution(c, [video(1280, 720)])).toBe(c);
    const t = cleaned({ title: "Candy 4K" });
    expect(withDetectedResolution(t, [video(3840, 2160)])).toBe(t);
  });

  it("ne touche à rien sans flux vidéo mesuré", () => {
    const c = cleaned();
    expect(withDetectedResolution(c, [audio])).toBe(c);
  });
});

describe("computeFileOutputName : définition détectée", () => {
  const base = { selAudio: new Set(["fre"]), selSubs: new Set<string>() };
  const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

  it("ajoute la définition quand le nom source n'en contient aucune", () => {
    const name = computeFileOutputName(prefs, { ...base, cleaned: cleaned(), streams: [video(640, 480), audio] });
    expect(name).toMatch(/^Candy S01E01 .*480p/i);
  });

  it("ne duplique pas une qualité déjà présente dans le nom source", () => {
    const name = computeFileOutputName(prefs, { ...base, cleaned: cleaned({ resolution: "1080p" }), streams: [video(1920, 1080), audio] });
    expect(count(name, /\d{3,4}p/gi)).toBe(1);
    expect(name).toMatch(/1080p/i);
  });

  it("corrige une qualité démentie par la vidéo, sans la doubler (ALE-156)", () => {
    const name = computeFileOutputName(prefs, { ...base, cleaned: cleaned({ resolution: "1080p" }), streams: [video(640, 480), audio] });
    expect(name).toMatch(/480p/i);
    expect(name).not.toMatch(/1080p/i);
  });

  it("rien si le gabarit n'a pas de bloc « Résolution »", () => {
    const p = { ...prefs, settingsFor: prefs.settingsFor, namingTemplates: { movie: "{title}", series: "{title} {se} {codec}", anime: "{title} {se}" } };
    const name = computeFileOutputName(p, { ...base, cleaned: cleaned(), streams: [video(640, 480), audio] });
    expect(name).not.toMatch(/480p/i);
  });
});

describe("applySeFormat (aperçus) : même repli que le nom de sortie", () => {
  const file = (c: CleanedName) => ({ output_name: "", filename: "Candy S01E01.mp4", path: "Candy S01E01.mp4", audio_langs: ["fre"], sub_langs: [], duration_secs: 1300, streams: [video(640, 480), audio], cleaned: c }) as unknown as AppFile;

  it("tags et gabarit : la définition détectée apparaît", () => {
    expect(applySeFormat(file(cleaned()), "S01E01")).toMatch(/480P/);
    const tpl = { movie: "{title} {resolution}", series: "{title} {se} {resolution}", anime: "{title} {se} {resolution}" };
    expect(applySeFormat(file(cleaned()), "S01E01", "", {}, tpl)).toBe("Candy S01E01 480P");
  });

  it("pas de doublon si le nom source donne déjà la qualité", () => {
    expect(applySeFormat(file(cleaned({ resolution: "480p" })), "S01E01").match(/480P/g)).toHaveLength(1);
  });
});
