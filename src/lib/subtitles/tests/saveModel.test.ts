import { describe, it, expect } from "vitest";
import { buildSavePlan, isoToLangCode, numberedPath, sanitizeComponent, savePathCandidates } from "../saveModel";

const VIDEO = "C:\\Films\\Film (2020).mkv";

describe("isoToLangCode", () => {
  it("isoToLangCode", () => {
    for (const [iso, code] of [
    ["fr", "fre"], ["fre", "fre"], ["fra", "fre"], ["fr-CA", "fre"], ["en", "eng"], ["ja", "jpn"], ["de", "ger"],
    ["und", "und"], ["xx", "xx"], ["", "und"], ["  ", "und"], ["FR", "fre"],
  ]) { expect(isoToLangCode(iso)).toBe(code); }
  });
});

describe("buildSavePlan", () => {
  it("buildSavePlan", () => {
    // next-to-video : même dossier, nom de la vidéo, fichier absent
    {
      expect(buildSavePlan(VIDEO, "fr", "next-to-video", undefined, [], false)).toEqual({
        targetPath: "C:\\Films\\Film (2020).fre.srt",
        willOverwrite: false,
      });
    }
    // collision sans overwrite → .2 puis .3
    {
      const base = "C:\\Films\\Film (2020).fre.srt";
      const p2 = buildSavePlan(VIDEO, "fr", "next-to-video", undefined, [base], false);
      expect(p2).toEqual({ targetPath: "C:\\Films\\Film (2020).fre.2.srt", willOverwrite: false, collisionNumber: 2 });
      const p3 = buildSavePlan(VIDEO, "fr", "next-to-video", undefined, [base, p2.targetPath], false);
      expect(p3.collisionNumber).toBe(3);
    }
    // collision avec overwrite → même chemin, willOverwrite
    {
      const base = "C:\\Films\\Film (2020).fre.srt";
      expect(buildSavePlan(VIDEO, "fr", "next-to-video", undefined, [base], true)).toEqual({ targetPath: base, willOverwrite: true });
    }
    // comparaison insensible à la casse
    {
      const p = buildSavePlan(VIDEO, "fr", "next-to-video", undefined, ["c:\\films\\film (2020).FRE.srt"], false);
      expect(p.collisionNumber).toBe(2);
    }
    // output-folder : dossier configuré et output_name
    {
      const p = buildSavePlan(VIDEO, "en", "output-folder", undefined, [], false, { outputDir: "D:\\Sortie", outputName: "Film 2020 MULTI" });
      expect(p.targetPath).toBe("D:\\Sortie\\Film 2020 MULTI.eng.srt");
    }
    // output-folder sans dossier configuré → erreur
    {
      expect(() => buildSavePlan(VIDEO, "en", "output-folder", undefined, [], false)).toThrow();
    }
    // custom : dans customDir
    {
      const p = buildSavePlan(VIDEO, "ja", "custom", "E:\\Subs\\", [], false, { outputName: "Film" });
      expect(p.targetPath).toBe("E:\\Subs\\Film.jpn.srt");
    }
    // custom sans dossier → erreur
    {
      expect(() => buildSavePlan(VIDEO, "ja", "custom", undefined, [], false)).toThrow();
    }
    // drapeaux forced / sdh dans le nom, comme l'extraction
    {
      const p = buildSavePlan(VIDEO, "fr", "next-to-video", undefined, [], false, { forced: true, sdh: true });
      expect(p.targetPath).toBe("C:\\Films\\Film (2020).fre.forced.sdh.srt");
    }
    // langue vide → und
    {
      expect(buildSavePlan(VIDEO, "", "next-to-video", undefined, [], false).targetPath).toBe("C:\\Films\\Film (2020).und.srt");
    }
    // nettoie le nom de base (caractères interdits)
    {
      const p = buildSavePlan(VIDEO, "fr", "custom", "E:\\S", [], false, { outputName: "A: B?" });
      expect(p.targetPath).toBe("E:\\S\\A B.fre.srt");
    }
    // chemins POSIX conservés
    {
      expect(buildSavePlan("/m/film.mkv", "fr", "next-to-video", undefined, [], false).targetPath).toBe("/m/film.fre.srt");
    }
  });
});

describe("candidats et utilitaires", () => {
  it("candidats et utilitaires", () => {
    // savePathCandidates : nom voulu puis variantes numérotées
    {
      const c = savePathCandidates(VIDEO, "fr", "next-to-video", undefined);
      expect(c[0]).toBe("C:\\Films\\Film (2020).fre.srt");
      expect(c[1]).toBe("C:\\Films\\Film (2020).fre.2.srt");
      expect(c).toHaveLength(20);
    }
    // numberedPath / sanitizeComponent
    {
      expect(numberedPath("C:\\a\\x.fre.srt", 4)).toBe("C:\\a\\x.fre.4.srt");
      expect(sanitizeComponent("  a<b>c. ")).toBe("a b c");
    }
  });
});
