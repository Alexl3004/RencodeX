import { describe, it, expect } from "vitest";
import {
  EXT_OFFSET_MAX_MS,
  decodeSubtitleBytes,
  defaultSubTitle,
  guessSubFile,
  previewSubtitleText,
  secondsToOffsetMs,
} from "../files/externalSub";

describe("secondsToOffsetMs", () => {
  it("convertit en millisecondes entières", () => {
    expect(secondsToOffsetMs(1.5)).toBe(1500);
    expect(secondsToOffsetMs(-2.25)).toBe(-2250);
    expect(secondsToOffsetMs(0.0004)).toBe(0);
  });
  it("borne à ±10 min et ramène le non fini à 0", () => {
    expect(secondsToOffsetMs(99999)).toBe(EXT_OFFSET_MAX_MS);
    expect(secondsToOffsetMs(-99999)).toBe(-EXT_OFFSET_MAX_MS);
    expect(secondsToOffsetMs(NaN)).toBe(0);
    expect(secondsToOffsetMs(Infinity)).toBe(0);
  });
  it("ne renvoie jamais -0", () => {
    expect(Object.is(secondsToOffsetMs(-0.0001), 0)).toBe(true);
  });
});

describe("guessSubFile", () => {
  it.each([
    ["D:\\subs\\Film (2020).fr.srt", "fre"],
    ["D:\\subs\\Film.fre.srt", "fre"],
    ["/subs/Film.FRA.srt", "fre"],
    ["Film.English.srt", "eng"],
    ["Film.eng.ass", "eng"],
    ["Show S01E02 VOSTFR.srt", "fre"],
    ["Film.de.srt", "ger"],
    ["Film.zh.srt", "chi"],
    ["Film.ja.srt", "jpn"],
  ])("%s → %s", (path, lang) => {
    expect(guessSubFile(path).lang).toBe(lang);
  });

  it("ne confond pas un mot du titre avec un code à 2 lettres", () => {
    expect(guessSubFile("Ma vie en rose.srt").lang).toBeNull();
    expect(guessSubFile("It.srt").lang).toBeNull();
    expect(guessSubFile("It (2017).srt").lang).toBeNull();
  });

  it("accepte un code à 2 lettres s'il est le dernier mot, drapeaux exclus", () => {
    expect(guessSubFile("It (2017).en.srt").lang).toBe("eng");
    expect(guessSubFile("Film.en.forced.srt").lang).toBe("eng");
  });

  it("retourne null sans indice", () => {
    expect(guessSubFile("Film.srt").lang).toBeNull();
    expect(guessSubFile("sous-titres.srt").lang).toBeNull();
  });

  it("détecte forcé et SDH en fin de nom", () => {
    expect(guessSubFile("Film.fr.forced.srt")).toEqual({ lang: "fre", forced: true, sdh: false });
    expect(guessSubFile("Film.en.sdh.srt")).toEqual({ lang: "eng", forced: false, sdh: true });
    expect(guessSubFile("The Forced Hand.fr.srt").forced).toBe(false);
  });
});

describe("defaultSubTitle", () => {
  it("nomme la langue et ajoute les drapeaux", () => {
    expect(defaultSubTitle("fre")).toBe("Français");
    expect(defaultSubTitle("eng", { forced: true })).toBe("Anglais (forcé)");
    expect(defaultSubTitle("fre", { forced: true, sdh: true })).toBe("Français (forcé, SDH)");
  });
});

describe("decodeSubtitleBytes", () => {
  it("lit l'UTF-8", () => {
    const r = decodeSubtitleBytes(new TextEncoder().encode("Où êtes-vous ?"));
    expect(r).toEqual({ text: "Où êtes-vous ?", utf8: true });
  });
  it("retombe sur Windows-1252 quand ce n'est pas de l'UTF-8", () => {
    // « é » = 0xE9 en Windows-1252 (séquence invalide en UTF-8)
    const r = decodeSubtitleBytes(new Uint8Array([0x63, 0x61, 0x66, 0xe9]));
    expect(r).toEqual({ text: "café", utf8: false });
  });
});

describe("previewSubtitleText", () => {
  it("SRT : ignore index et minutage, retire les balises", () => {
    const srt = "\uFEFF1\r\n00:00:05,000 --> 00:00:07,000\r\n<i>Bonjour</i>\r\ntout le monde\r\n\r\n2\r\n00:00:08,000 --> 00:00:09,000\r\nSalut !\r\n";
    expect(previewSubtitleText(srt, "subrip")).toEqual(["Bonjour", "tout le monde", "Salut !"]);
  });
  it("ASS : prend le texte des Dialogue, sans styles ni \\N", () => {
    const ass = [
      "[Events]",
      "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
      "Dialogue: 0,0:00:05.00,0:00:07.00,Default,,0,0,0,,{\\an8}Hello\\Nworld, again",
      "Dialogue: 0,0:00:08.00,0:00:09.00,Default,,0,0,0,,Second",
    ].join("\n");
    expect(previewSubtitleText(ass, "ass")).toEqual(["Hello world, again", "Second"]);
  });
  it("respecte maxLines", () => {
    const srt = Array.from({ length: 20 }, (_, i) => `${i + 1}\n00:00:0${i % 10},000 --> 00:00:09,000\nL${i}\n`).join("\n");
    expect(previewSubtitleText(srt, "subrip", 3)).toEqual(["L0", "L1", "L2"]);
  });
});
