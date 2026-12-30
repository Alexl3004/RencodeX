import { describe, it, expect } from "vitest";
import {
  fuzzyScore, fuzzyRank, parsePaletteQuery, pushRecent, sanitizeRecents, searchNav, PALETTE_RECENTS_MAX, disabledReason,
  searchToggles, mergePaletteItems, rankPaletteItems, toggleValueLabel, PALETTE_TOGGLES, type ToggleValues,
} from "../app/paletteModel";

describe("fuzzyScore", () => {
  it("fuzzyScore", () => {
    // accepte une sous-séquence, accents et casse ignorés
    {
      expect(fuzzyScore("detec", "Détection")).not.toBeNull();
      expect(fuzzyScore("VDL", "Vider la liste")).not.toBeNull();
    }
    // refuse quand une lettre manque ou que l'ordre n'est pas respecté
    {
      expect(fuzzyScore("xz", "Détection")).toBeNull();
      expect(fuzzyScore("tced", "Détection")).toBeNull();
      expect(fuzzyScore("", "Détection")).toBeNull();
    }
    // préfère les débuts de mot et les lettres consécutives
    {
      const wordStart = fuzzyScore("vl", "Vider la liste")!;
      const scattered = fuzzyScore("vl", "Evolution")!;
      expect(wordStart).toBeGreaterThan(scattered);
      expect(fuzzyScore("dete", "Détection")!).toBeGreaterThan(fuzzyScore("dete", "Détail de la sélection")!);
    }
  });
});

describe("fuzzyRank", () => {
  it("trie du meilleur au moins bon et garde l'ordre d'origine à égalité", () => {
    const items = ["Lancer l'encodage", "Vider la liste", "Valider la liste"];
    const out = fuzzyRank("vl", items, (x) => x);
    expect(out[0]).toBe("Vider la liste");
    expect(out).not.toContain("Lancer l'encodage");
  });
});

describe("parsePaletteQuery", () => {
  it("parsePaletteQuery", () => {
    // sans préfixe : les deux listes
    {
      expect(parsePaletteQuery("  thème ")).toEqual({ mode: "all", text: "thème" });
      expect(parsePaletteQuery("")).toEqual({ mode: "all", text: "" });
    }
    // > : actions seules ; @ : destinations seules
    {
      expect(parsePaletteQuery(">lancer")).toEqual({ mode: "actions", text: "lancer" });
      expect(parsePaletteQuery("  > lancer ")).toEqual({ mode: "actions", text: "lancer" });
      expect(parsePaletteQuery("@ tmdb")).toEqual({ mode: "nav", text: "tmdb" });
      expect(parsePaletteQuery(">")).toEqual({ mode: "actions", text: "" });
    }
  });
});

describe("récents", () => {
  it("récents", () => {
    // met en tête, sans doublon, borné
    {
      expect(pushRecent(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
      const many = ["a", "b", "c", "d", "e"];
      expect(pushRecent(many, "f")).toHaveLength(PALETTE_RECENTS_MAX);
      expect(pushRecent(many, "f")[0]).toBe("f");
    }
    // ne modifie pas la liste d'origine
    {
      const src = ["a", "b"];
      pushRecent(src, "c");
      expect(src).toEqual(["a", "b"]);
    }
    // lecture tolérante d'une valeur enregistrée
    {
      expect(sanitizeRecents(null)).toEqual([]);
      expect(sanitizeRecents({})).toEqual([]);
      expect(sanitizeRecents(["a", 3, "", "a", "b"])).toEqual(["a", "b"]);
    }
  });
});

describe("searchNav (complément approché)", () => {
  it("searchNav (complément approché)", () => {
    // garde les résultats exacts en tête
    {
      const out = searchNav("détection");
      expect(out[0].target.id).toBe("settings-detection");
    }
    // retrouve une destination par ses initiales / lettres espacées
    {
      expect(searchNav("dtctn").some((e) => e.target.id === "settings-detection")).toBe(true);
    }
    // requête vide : aucune destination ; limite respectée
    {
      expect(searchNav("")).toEqual([]);
      expect(searchNav("a", 3).length).toBeLessThanOrEqual(3);
    }
  });
});

describe("disabledReason (actions indisponibles)", () => {
  const idle = { encoding: false, extractingSubs: false };

  it("disabledReason (actions indisponibles)", () => {
    // pendant un encodage : extraction, préréglages, sortie et création sont indisponibles avec leur raison
    {
      for (const id of ["extract-subs", "cycle-preset", "create-preset"]) {
        expect(disabledReason(id, { ...idle, encoding: true })).toBe("Indisponible pendant l'encodage");
        expect(disabledReason(id, idle)).toBeNull();
      }
    }
    // « Vider la session » est refusée pendant un encodage comme pendant une extraction
    {
      expect(disabledReason("clear-session", { ...idle, encoding: true })).not.toBeNull();
      expect(disabledReason("clear-session", { ...idle, extractingSubs: true })).not.toBeNull();
      expect(disabledReason("clear-session", idle)).toBeNull();
    }
    // Pause / Reprise n'a de sens que pendant un traitement
    {
      expect(disabledReason("pause-resume", idle)).toBe("Aucun traitement en cours");
      expect(disabledReason("pause-resume", { ...idle, encoding: true })).toBeNull();
      expect(disabledReason("pause-resume", { ...idle, extractingSubs: true })).toBeNull();
    }
    // les autres actions restent disponibles
    {
      expect(disabledReason("add-files", { encoding: true, extractingSubs: true })).toBeNull();
    }
  });
});

describe("réglages basculables", () => {
  const values: ToggleValues = { lightMode: false, verifyEnabled: true, startRecap: false, batchRun: true, batchSummary: true, autoOpenInfos: false, nativeBatch: true, nativeFile: true };

  it("réglages basculables", () => {
    // requête vide : aucun réglage (la liste vide reste celle des actions)
    {
      expect(searchToggles("", values)).toEqual([]);
      expect(searchToggles("   ", values)).toEqual([]);
    }
    // trouve par libellé, mot-clé ou fil d'Ariane, accents ignorés, avec la valeur actuelle
    {
      expect(searchToggles("verification", values).map((t) => [t.id, t.on])).toEqual([["verifyEnabled", true]]);
      expect(searchToggles("recapitulatif", values)[0]).toMatchObject({ id: "startRecap", on: false });
      expect(searchToggles("bilan", values)[0].id).toBe("batchSummary");
      expect(searchToggles("deroulement", values, 6).map((t) => t.id).sort()).toEqual(["autoOpenInfos", "batchRun", "batchSummary", "startRecap"]);
      expect(searchToggles("clair", values)[0]).toMatchObject({ id: "lightMode", on: false });
      expect(searchToggles("windows", values).map((t) => [t.id, t.on]).sort()).toEqual([["nativeBatch", true], ["nativeFile", true]]);
      expect(searchToggles("infos", values)[0]).toMatchObject({ id: "autoOpenInfos", on: false });
    }
    // accepte une recherche approchée sur le libellé et respecte la limite
    {
      expect(searchToggles("vcf", values).map((t) => t.id)).toContain("verifyEnabled");
      expect(searchToggles("notifications", values, 1)).toHaveLength(1);
      expect(searchToggles("notifications", values, 0)).toEqual([]);
    }
    // ne modifie pas les valeurs fournies et libelle Oui / Non
    {
      searchToggles("lot", values);
      expect(values.startRecap).toBe(false);
      expect(toggleValueLabel(true)).toBe("Oui");
      expect(toggleValueLabel(false)).toBe("Non");
    }
    // les ids sont uniques et mergePaletteItems place les réglages entre actions et destinations
    {
      expect(new Set(PALETTE_TOGGLES.map((t) => t.id)).size).toBe(PALETTE_TOGGLES.length);
      const t = searchToggles("lot", values)[0];
      const out = mergePaletteItems(["a1"], [], [t]);
      expect(out.map((i) => i.kind)).toEqual(["action", "toggle"]);
    }
  });
});

describe("rankPaletteItems (Entrée lance le premier résultat)", () => {
  const values = Object.fromEntries(PALETTE_TOGGLES.map((t) => [t.id, false])) as unknown as ToggleValues;
  const actions = ["Replier / déplier la colonne de vues", "Lancer l'encodage", "Vider la liste"].map((label) => ({ label, hay: label }));
  const first = (q: string) => {
    const it = rankPaletteItems(q, mergePaletteItems(fuzzyRank(q, actions, (a) => a.label), searchNav(q), searchToggles(q, values)), (a) => a)[0];
    return it.kind === "nav" ? it.entry.label : it.kind === "toggle" ? it.toggle.label : it.action.label;
  };
  it("met le mot exact devant les correspondances approchées", () => {
    expect(first("cq")).toBe("Qualité vidéo (CQ)");
    expect(first("crf")).toBe("Qualité vidéo (CQ)");
    expect(first("revue")).toBe("Revue avant l'encodage");
    expect(first("hdr")).toBe("Préserver Dolby Vision");
  });
  it("garde les correspondances approchées quand rien d'autre ne correspond", () => {
    expect(first("vdl")).toBe("Vider la liste");
  });
});
