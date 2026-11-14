import { describe, expect, it } from "vitest";
import { INSPECTOR_TABS, type InspectorTab } from "../inspectorModel";
import {
  INSPECTOR_SECTIONS, SECTION_TABS, sectionOf, sectionSummary, sectionTabs, streamsSummary, tabToOpen, type SummaryFile,
} from "../inspectorSections";

describe("sections de l'inspecteur", () => {
  it("sections de l'inspecteur", () => {
    // range chaque onglet dans exactement une section
    {
      for (const t of INSPECTOR_TABS) {
        const owners = INSPECTOR_SECTIONS.filter((s) => SECTION_TABS[s].includes(t));
        expect(owners).toHaveLength(1);
      }
    }
    // isole Détection, range Infos dans Avancé et Sous-titres dans Pistes
    {
      expect(sectionOf("detection")).toBe("detection");
      expect(sectionOf("infos")).toBe("avance");
      expect(sectionOf("soustitres")).toBe("pistes");
      expect(sectionOf("apercu")).toBe("sortie");
      expect(sectionOf("commande")).toBe("avance");
    }
    // ne garde que les onglets visibles d'une section
    {
      const visible: InspectorTab[] = ["infos", "pistes", "soustitres", "apercu"];
      expect(sectionTabs("avance", visible)).toEqual(["infos"]);
      expect(sectionTabs("detection", visible)).toEqual([]);
      expect(sectionTabs("verification", visible)).toEqual([]);
    }
    // ouvre le dernier sous-onglet avancé s'il est visible, sinon le premier
    {
      expect(tabToOpen("avance", INSPECTOR_TABS, "commande")).toBe("commande");
      expect(tabToOpen("avance", ["chapitre", "configuration"], "commande")).toBe("chapitre");
      expect(tabToOpen("detection", INSPECTOR_TABS)).toBe("detection");
      expect(tabToOpen("avance", INSPECTOR_TABS)).toBe("infos");
      expect(tabToOpen("verification", ["infos"])).toBeNull();
    }
  });
});

describe("résumés", () => {
  const file: SummaryFile = {
    filename: "Show.S01E01.mkv",
    container: "matroska,webm",
    duration_secs: 2826,
    streams: [
      { index: 0, codec_type: "video", codec_name: "h264", language: "", width: 1920, height: 1080 },
      { index: 1, codec_type: "audio", codec_name: "eac3", language: "eng" },
      { index: 2, codec_type: "subtitle", codec_name: "subrip", language: "fre" },
      { index: 3, codec_type: "subtitle", codec_name: "subrip", language: "eng" },
    ],
    output_name: "Show.S01E01.1080p.HEVC",
    output_ext: "mkv",
    status: "ready",
    result: undefined,
  } as SummaryFile;

  it("résumés", () => {
    // compte les pistes par type
    {
      expect(streamsSummary(file.streams)).toBe("1 vidéo · 1 audio · 2 sous-titres");
      expect(streamsSummary([])).toBe("");
    }
    // donne un résumé par section
    {
      expect(sectionSummary("detection", file)).toBe("");
      expect(sectionSummary("sortie", file)).toBe("Show.S01E01.1080p.HEVC.mkv");
      expect(sectionSummary("verification", file)).toBe("Après l'encodage");
      expect(sectionSummary("verification", { ...file, status: "done" })).toBe("Non vérifié");
      expect(sectionSummary("pistes", null)).toBe("");
    }
  });
});
