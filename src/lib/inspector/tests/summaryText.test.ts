import { describe, expect, it } from "vitest";
import { keptText, roughClock, sizeTotal, videoCounts, videoText } from "../summaryText";

const t = (kind: "audio" | "subtitle" | "video", lang: string, langLabel: string, over: Record<string, unknown> = {}) =>
  ({ kind, lang, langLabel, region: "", included: true, isCommentary: false, isAudioDescription: false, output: { text: "" }, ...over }) as never;

describe("keptText", () => {
  it("audio : langue et canaux, dans l'ordre de sortie", () => {
    const v = [t("audio", "fre", "Français", { output: { text: "AAC · 5.1" } }), t("audio", "jpn", "Japonais", { output: { text: "AAC · 2.0" } })];
    expect(keptText(v, "audio")).toEqual({ kept: "Français 5.1, Japonais 2.0", removed: "" });
  });
  it("sous-titres : doublons comptés, pistes retirées nommées", () => {
    const v = [t("subtitle", "fre", "Français"), t("subtitle", "fre", "Français"), t("subtitle", "eng", "Anglais", { included: false })];
    expect(keptText(v, "subtitle")).toEqual({ kept: "Français ×2", removed: "Anglais retiré" });
  });
  it("tout retiré : « Aucun », et ce qui est retiré", () => {
    const v = [t("subtitle", "eng", "Anglais", { included: false }), t("subtitle", "ita", "Italien", { included: false })];
    expect(keptText(v, "subtitle")).toEqual({ kept: "Aucun", removed: "Anglais, Italien retirés" });
  });
  it("langue non déclarée : dite inconnue, jamais comptée comme absente", () => {
    expect(keptText([t("audio", "und", "und")], "audio").kept).toBe("Langue inconnue");
  });
  it("sous-titre ajouté depuis un fichier", () => {
    expect(keptText([], "subtitle", ["Français"]).kept).toBe("Français (fichier ajouté)");
  });
});

describe("vidéo, tailles et durées", () => {
  it("réencodage et copie", () => {
    expect(videoText("H.265", "H.264", "1080p")).toEqual({ text: "H.265 · 1080p · 10 bits", note: "" });
    expect(videoText("H.264", "HEVC", "—")).toEqual({ text: "H.264 · 8 bits", note: "" });
    expect(videoText(null, "HEVC", "1080p")).toEqual({ text: "H.265 · 1080p", note: "sans réencodage" });
  });
  it("sélection : le plus fréquent d'abord", () => expect(videoCounts([null, "H.265", "H.265"])).toBe("H.265 ×2, copie ×1"));
  it("total : pas de chiffre s'il manque une estimation", () => {
    expect(sizeTotal([{ sourceMb: 100, outMb: 40, done: false }, { sourceMb: 50, outMb: null, done: false }])).toEqual({ sourceMb: 150, outMb: null, real: false });
    expect(sizeTotal([{ sourceMb: 100, outMb: 40, done: true }])).toEqual({ sourceMb: 100, outMb: 40, real: true });
  });
  it("temps restant arrondi", () => {
    expect([25, 2400, 3900].map(roughClock)).toEqual(["25 s", "40 min", "1 h 05 min"]);
  });
});
