import { describe, expect, it } from "vitest";
import { parseAss, parseSrt, retimeTrack } from "../subtitleModel";
import {
  STYLE_PRESETS, addStyle, assToCss, cssToAss, deleteStyle, formatAssTime, presetPatch, previewCue, renameStyle,
  serializeAss, setCueStyle, srtToAssText, styleUsage, toAss, updateStyle,
} from "../assModel";
import { updateCueText } from "../cueEdits";

const ASS = [
  "[Script Info]",
  "Title: Test",
  "ScriptType: v4.00+",
  "PlayResX: 1920",
  "PlayResY: 1080",
  "",
  "[V4+ Styles]",
  "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
  "Style: Default,Arial,70,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,2,60,60,50,1",
  "Style: Haut,Verdana,60,&H0000FFFF,&H000000FF,&H00000000,&H80000000,0,-1,0,0,100,100,0,0,1,2,0,8,60,60,40,1",
  "",
  "[Events]",
  "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  "Dialogue: 0,0:00:01.50,0:00:03.00,Default,Jean,0,0,0,,{\\an8}{\\i1}Bonjour{\\i0}, monde\\Nligne 2",
  "Comment: 0,0:00:04.00,0:00:05.00,Default,,0,0,0,,note",
  "Dialogue: 1,0:00:06.00,0:00:07.00,Haut,,10,10,20,,Fin",
  "",
  "[Fonts]",
  "fontname: x.ttf",
].join("\n");

describe("lecture ASS complète", () => {
  it("lecture ASS complète", () => {
    // lit styles, colonnes et texte brut
    {
      const t = parseAss(ASS);
      expect(t.ass?.styles.map((s) => s.name)).toEqual(["Default", "Haut"]);
      expect(t.ass?.styles[0]).toMatchObject({ fontname: "Arial", fontsize: 70, bold: true, italic: false, alignment: 2 });
      expect(t.ass?.styles[1]).toMatchObject({ italic: true, alignment: 8, primaryColour: "&H0000FFFF" });
      expect(t.cues[0].text).toBe("Bonjour, monde\nligne 2");
      expect(t.cues[0].ass).toMatchObject({ style: "Default", name: "Jean", raw: "{\\an8}{\\i1}Bonjour{\\i0}, monde\\Nligne 2" });
      expect(t.cues[1].ass).toMatchObject({ layer: 1, style: "Haut", marginV: 20 });
      expect(t.ass?.passthrough).toHaveLength(1);
      expect(t.ass?.extra).toEqual(["[Fonts]", "fontname: x.ttf"]);
    }
    // styles SSA : alignement et couleurs décimales ramenés à l'ASS
    {
      const ssa = "[Script Info]\nScriptType: v4.00\n[V4 Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, TertiaryColour, BackColour, Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, AlphaLevel, Encoding\nStyle: Default,Arial,20,16777215,65535,0,0,0,0,1,2,0,6,10,10,10,0,0\n";
      const s = parseAss(ssa).ass!.styles[0];
      expect(s.alignment).toBe(8);
      expect(s.primaryColour).toBe("&H00FFFFFF");
    }
    // sans styles → un style Default
    {
      expect(parseAss("[Events]\nDialogue: 0,0:00:01.00,0:00:02.00,X,,0,0,0,,A").ass?.styles.map((s) => s.name)).toEqual(["Default"]);
    }
  });
});

describe("écriture ASS", () => {
  it("écriture ASS", () => {
    // aller-retour sans perte (balises, styles, commentaires, sections)
    {
      const t = parseAss(ASS);
      const out = serializeAss(t);
      expect(out).toContain("Dialogue: 0,0:00:01.50,0:00:03.00,Default,Jean,0,0,0,,{\\an8}{\\i1}Bonjour{\\i0}, monde\\Nligne 2");
      expect(out).toContain("Comment: 0,0:00:04.00,0:00:05.00,Default,,0,0,0,,note");
      expect(out).toContain("Style: Haut,Verdana,60,&H0000FFFF,&H000000FF,&H00000000,&H80000000,0,-1,0,0,100,100,0,0,1,2,0,8,60,60,40,1");
      expect(out).toContain("[Fonts]\nfontname: x.ttf");
      const again = parseAss(out);
      expect(serializeAss(again)).toBe(out);
    }
    // réplique modifiée : réécrite depuis le texte, balises de tête conservées
    {
      const t = parseAss(ASS);
      const r = updateCueText(t, 0, "Salut\nà tous");
      if ("error" in r) throw new Error(r.error);
      expect(serializeAss(r.track)).toContain(",Jean,0,0,0,,{\\an8}Salut\\Nà tous");
    }
    // garde le style des répliques après re-minutage
    {
      const t = retimeTrack(parseAss(ASS), { offsetMs: 1000 });
      expect(serializeAss(t)).toContain("Dialogue: 1,0:00:07.00,0:00:08.00,Haut,");
    }
    // temps en centisecondes
    {
      expect(formatAssTime(3_723_045)).toBe("1:02:03.05");
      expect(formatAssTime(0)).toBe("0:00:00.00");
    }
  });
});

describe("SRT → ASS", () => {
  const srt = parseSrt("1\n00:00:01,000 --> 00:00:02,000\n<i>Bonjour</i>\n<font color=\"#ff0000\">rouge</font>\n");

  it("SRT → ASS", () => {
    // convertit les balises et nettoie le texte
    {
      expect(srtToAssText("<i>a</i> <b>b</b>\nc")).toBe("{\\i1}a{\\i0} {\\b1}b{\\b0}\\Nc");
      const t = toAss(srt);
      expect(t.format).toBe("ass");
      expect(t.cues[0].text).toBe("Bonjour\nrouge");
      const out = serializeAss(t);
      expect(out).toContain("PlayResY: 1080");
      expect(out).toContain(",Default,,0,0,0,,{\\i1}Bonjour{\\i0}\\N{\\c&H0000FF&}rouge{\\c}");
    }
    // piste déjà ASS : inchangée
    {
      const t = parseAss(ASS);
      expect(toAss(t)).toBe(t);
    }
  });
});

describe("styles", () => {
  const t = parseAss(ASS);

  it("styles", () => {
    // modifie, ajoute, renomme, supprime
    {
      const u = updateStyle(t, "Default", { fontsize: 80 });
      if ("error" in u) throw new Error(u.error);
      expect(u.track.ass?.styles[0].fontsize).toBe(80);
      expect(t.ass?.styles[0].fontsize).toBe(70);
  
      const a = addStyle(t, "Default");
      if ("error" in a) throw new Error(a.error);
      expect(a.name).toBe("Default copie");
      expect(addStyle(t, undefined, "haut")).toHaveProperty("error");
  
      const r = renameStyle(t, "Haut", "Titre");
      if ("error" in r) throw new Error(r.error);
      expect(r.track.cues[1].ass?.style).toBe("Titre");
  
      const d = deleteStyle(t, "Haut");
      if ("error" in d) throw new Error(d.error);
      expect(d.track.cues[1].ass?.style).toBe("Default");
      expect(deleteStyle(d.track, "Default")).toHaveProperty("error");
    }
    // style d'une réplique et usage
    {
      const r = setCueStyle(t, 0, "Haut");
      if ("error" in r) throw new Error(r.error);
      expect(styleUsage(r.track).get("Haut")).toBe(2);
      expect(setCueStyle(t, 0, "Inconnu")).toHaveProperty("error");
    }
    // préréglage ramené à la résolution du script
    {
      const small = parseAss("[Script Info]\nPlayResY: 540\n[Events]\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,A");
      const p = presetPatch(small, STYLE_PRESETS[0]);
      expect(p.fontsize).toBe(36);
    }
  });
});

describe("couleurs et aperçu", () => {
  it("couleurs et aperçu", () => {
    // ASS ↔ CSS
    {
      expect(assToCss("&H0000FFFF")).toEqual({ hex: "#ffff00", opacity: 1 });
      expect(assToCss("&H80000000").opacity).toBeCloseTo(0.5, 1);
      expect(cssToAss("#ffff00")).toBe("&H0000FFFF");
      expect(cssToAss("#000000", 0)).toBe("&HFF000000");
    }
    // aperçu : taille ramenée à la hauteur affichée, \an de tête lu
    {
      const t = parseAss(ASS);
      const p = previewCue(t, t.cues[0], 540);
      expect(p.fontSize).toBe(35);
      expect(p.alignment).toBe(8);
      expect(p.fontWeight).toBe(700);
      expect(previewCue(t, t.cues[1], 540).fontStyle).toBe("italic");
    }
  });
});
