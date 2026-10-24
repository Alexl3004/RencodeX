// Tableau « Règles par codec source » (lot 1). Les .svelte ne se chargent pas sous Vitest : on teste le modèle pur
// (audioCodecTable.ts) et, en texte brut, le câblage des composants.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SRC, KNOWN_CODECS, applyAction, applyTarget, getRule, isTargetAvailable, rowView, targetOptions, type AudioRule,
} from "../encoding/audioCodecTable";

const raw = import.meta.glob<string>(["/src/ui/encoding/AudioTab.svelte", "/src/ui/encoding/AudioCodecTable.svelte", "/src/ui/base/Segmented.svelte"], {
  query: "?raw", import: "default", eager: true,
});
// Sans commentaires HTML / bloc : on teste le code, pas la documentation.
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
const file = (suffix: string) => code(raw[Object.keys(raw).find((k) => k.endsWith(suffix))!]);

const reenc = (targetCodec: AudioRule["targetCodec"]): AudioRule => ({ action: "reencode", targetCodec });
const copy = (targetCodec: AudioRule["targetCodec"]): AudioRule => ({ action: "copy", targetCodec });

describe("OPUS grisé (jamais supprimé) en MP4", () => {
  it("les trois cibles restent listées dans les deux conteneurs", () => {
    expect(targetOptions("mkv").map((o) => o.id)).toEqual(["aac", "ac3", "opus"]);
    expect(targetOptions("mp4").map((o) => o.id)).toEqual(["aac", "ac3", "opus"]);
  });
  it("OPUS désactivé en MP4 uniquement", () => {
    expect(targetOptions("mp4").find((o) => o.id === "opus")?.disabled).toBe(true);
    expect(targetOptions("mp4").filter((o) => o.id !== "opus").every((o) => !o.disabled)).toBe(true);
    expect(targetOptions("mkv").every((o) => !o.disabled)).toBe(true);
  });
  it("isTargetAvailable", () => {
    expect(isTargetAvailable("opus", "mp4")).toBe(false);
    expect(isTargetAvailable("opus", "mkv")).toBe(true);
    expect(isTargetAvailable("aac", "mp4")).toBe(true);
  });
  it("règle OPUS mémorisée + MP4 : cible signalée bloquée (pas réécrite)", () => {
    const v = rowView(reenc("opus"), "mp4", 192);
    expect(v.targetBlocked).toBe(true);
    expect(v.target).toBe("opus");
    expect(rowView(reenc("opus"), "mkv", 192).targetBlocked).toBe(false);
  });
  it("en Copier, une cible OPUS mémorisée n'est pas signalée (la piste n'est pas réencodée)", () => {
    expect(rowView(copy("opus"), "mp4", 192).targetBlocked).toBe(false);
  });
});

describe("copy ↔ reencode met à jour la ligne (cible, débit)", () => {
  it("Copier : cible grisée, pas de débit ; la cible mémorisée est conservée", () => {
    const v = rowView(applyAction(reenc("ac3"), "copy"), "mkv", 192);
    expect(v).toMatchObject({ isCopy: true, targetDisabled: true, target: "ac3", bitrate: null });
  });
  it("retour en Réencoder : cible réactivée, même cible, débit hérité affiché", () => {
    const back = applyAction(applyAction(reenc("ac3"), "copy"), "reencode");
    expect(back).toEqual(reenc("ac3"));
    expect(rowView(back, "mkv", 256)).toMatchObject({ isCopy: false, targetDisabled: false, target: "ac3", bitrate: 256 });
  });
  it("choisir une cible depuis Copier bascule en Réencoder (comportement historique de setTarget)", () => {
    expect(applyTarget(copy("aac"), "opus")).toEqual(reenc("opus"));
  });
  it("le débit affiché suit le groupe Débit de réencodage", () => {
    expect(rowView(reenc("aac"), "mkv", 128).bitrate).toBe(128);
    expect(rowView(reenc("aac"), "mkv", 320).bitrate).toBe(320);
  });
  it("les fonctions ne mutent pas la règle d'origine", () => {
    const r = reenc("aac");
    applyAction(r, "copy"); applyTarget(r, "ac3");
    expect(r).toEqual(reenc("aac"));
  });
});

describe("règle effective (inchangée)", () => {
  it("codec sans règle → __default__ → AAC réencodé", () => {
    expect(getRule({ __default__: copy("ac3") }, "dts")).toEqual(copy("ac3"));
    expect(getRule({}, "dts")).toEqual(reenc("aac"));
    expect(getRule({ dts: reenc("opus"), __default__: copy("ac3") }, "dts")).toEqual(reenc("opus"));
  });
  it("12 lignes possibles : 11 codecs connus + « Autres codecs »", () => {
    expect(KNOWN_CODECS).toHaveLength(11);
    expect(DEFAULT_SRC.id).toBe("__default__");
  });
});

describe("câblage des composants", () => {
  const tab = file("AudioTab.svelte");
  const table = file("AudioCodecTable.svelte");
  it("AudioTab utilise le tableau et n'a plus de SettingRow ni de cartes par codec", () => {
    expect(tab).toContain("<AudioCodecTable");
    expect(tab).not.toContain("SettingRow");
    expect(tab).not.toContain("ruleRow");
  });
  it("le tableau a 4 colonnes en-tête visibles et une ligne par codec", () => {
    for (const h of ["Codec", "Action", "Cible", "Débit"]) expect(table).toContain(`>${h}</th>`);
    expect(table).toContain("{#each sources as src (src.id)}");
    expect(table).not.toMatch(/tr:nth-child|tr\.[a-z-]*(even|odd)/); // pas de fond alterné par ligne
  });
  it("le tableau ne contient aucune logique de règle (il émet onaction / ontarget)", () => {
    expect(table).not.toContain("setAudioCodecRule");
    expect(table).toContain("onaction(");
    expect(table).toContain("ontarget(");
  });
  it("une seule fenêtre dense, pas de nouvelle option : le débit reste global", () => {
    expect(tab).toContain("encoder.setAudioBitrate");
    expect(tab).not.toMatch(/bitrateByCodec|perCodecBitrate/);
  });
  it("Segmented : disabled/compact optionnels, rétro-compatibles", () => {
    const seg = file("Segmented.svelte");
    expect(seg).toContain("compact = false");
    expect(seg).toContain("disabled = false");
  });
});
