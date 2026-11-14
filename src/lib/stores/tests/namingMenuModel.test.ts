import { describe, it, expect } from "vitest";
import {
  CUSTOM_TEMPLATE_ID, MAX_RECENT_TEAMS, NO_TEAM_LABEL, TEMPLATE_PRESETS, TEMPLATE_TOGGLE_LABEL, buildFormatMenu, buildLangTagsMenu,
  buildTagsMenu, describeLangTagWhen, buildPreviewMenu, buildTeamMenu, buildTemplateMenu, ellipsize, matchTemplatePreset,
  namesToClipboard, pushRecentTeam, sanitizeRecentTeams, templatesToClipboard,
} from "../app/namingMenuModel";
import { DEFAULT_TAG_ORDER, DEFAULT_TEMPLATES } from "../naming";

const TPL = { movie: "{title} {year} {team}", series: "{title} {se} {audio}", anime: "{title} {se}" };

describe("buildFormatMenu", () => {
  it("sept groupes de radios, un seul coché par groupe", () => {
    const m = buildFormatMenu({
      titleCase: "title", seasonEpisodeFormat: "1x01", resolutionCase: "lower", codecFormat: "HEVC",
      providerCase: "hidden", tagSeparator: ".", yearFormat: "plain",
    });
    expect(m.groups.map((g) => g.id)).toEqual(["title", "se", "resolution", "codec", "provider", "separator", "year"]);
    expect(m.groups.map((g) => g.radios.filter((r) => r.checked).map((r) => r.id)))
      .toEqual([["title"], ["1x01"], ["lower"], ["HEVC"], ["hidden"], ["."], ["plain"]]);
    expect(m.groups[2].radios.map((r) => r.label)).toEqual(["1080P", "1080p"]);
  });
});

describe("buildTagsMenu", () => {
  it("buildTagsMenu", () => {
    // une case par tag dans l'ordre du nom, sans l'ID TMDB ; décochée si le tag est masqué
    {
      const m = buildTagsMenu(DEFAULT_TAG_ORDER, new Set(["hdr"]), false);
      expect(m.toggles.some((t) => t.id === "tmdbid")).toBe(false);
      expect(m.toggles.length).toBe(DEFAULT_TAG_ORDER.length - 1);
      expect(m.toggles.find((t) => t.id === "hdr")?.checked).toBe(false);
      expect(m.toggles.find((t) => t.id === "codec")?.checked).toBe(true);
      expect(m.inactiveNote).toBeNull();
    }
    // mode gabarit : les cases sont signalées sans effet
    {
      expect(buildTagsMenu(DEFAULT_TAG_ORDER, new Set(), true).inactiveNote).not.toBeNull();
    }
  });
});

describe("modèles prêts à l'emploi", () => {
  it("modèles prêts à l'emploi", () => {
    // reconnaît le modèle correspondant aux gabarits, sinon « Personnalisé » coché
    {
      expect(matchTemplatePreset(DEFAULT_TEMPLATES)?.id).toBe("full");
      const def = buildTemplateMenu({ useTemplate: true, templates: DEFAULT_TEMPLATES, activeKind: null });
      expect(def.presets.filter((r) => r.checked).map((r) => r.id)).toEqual(["full"]);
      expect(def.presets.some((r) => r.id === CUSTOM_TEMPLATE_ID)).toBe(false);
      const custom = buildTemplateMenu({ useTemplate: true, templates: TPL, activeKind: null });
      expect(custom.presets.filter((r) => r.checked).map((r) => r.id)).toEqual([CUSTOM_TEMPLATE_ID]);
    }
    // gabarit personnalisé mis de côté : « Personnalisé » reste proposé pour y revenir
    {
      const plex = TEMPLATE_PRESETS.find((p) => p.id === "plex")!.templates;
      const m = buildTemplateMenu({ useTemplate: true, templates: plex, activeKind: null, savedCustom: TPL });
      expect(m.presets.find((r) => r.id === CUSTOM_TEMPLATE_ID)).toEqual({ id: CUSTOM_TEMPLATE_ID, label: "Personnalisé", checked: false });
      expect(m.presets.find((r) => r.id === "plex")?.checked).toBe(true);
    }
    // copie : le gabarit du type actif, sinon les trois
    {
      expect(templatesToClipboard(TPL, "anime")).toBe("{title} {se}");
      expect(templatesToClipboard(TPL, null).split("\n")).toEqual([
        "Film : {title} {year} {team}", "Série : {title} {se} {audio}", "Anime : {title} {se}",
      ]);
    }
  });
});

describe("buildTemplateMenu", () => {
  it("buildTemplateMenu", () => {
    // modèle personnalisé inactif : tags, gabarits marqués inactifs
    {
      const m = buildTemplateMenu({ useTemplate: false, templates: TPL, activeKind: null });
      expect(m.toggle).toEqual({ label: TEMPLATE_TOGGLE_LABEL, checked: false });
      expect(m.value).toBe("Tags");
      expect(m.heading).toBe("Gabarits (inactif)");
      expect(m.lines.map((l) => l.kind)).toEqual(["movie", "series", "anime"]);
      expect(m.lines[0].label).toBe("Film : {title} {year} {team}");
    }
    // un fichier ciblé : seul son gabarit est affiché
    {
      const m = buildTemplateMenu({ useTemplate: true, templates: TPL, activeKind: "anime" });
      expect(m.toggle.checked).toBe(true);
      expect(m.value).toBe("Gabarit");
      expect(m.heading).toBe("Gabarit anime");
      expect(m.lines).toEqual([{ kind: "anime", label: "{title} {se}" }]);
    }
  });
});

describe("ellipsize", () => {
  it("tronque et normalise les espaces", () => {
    expect(ellipsize("a   b", 10)).toBe("a b");
    expect(ellipsize("abcdefghij", 5)).toBe("abcd…");
  });
});

describe("teams récentes", () => {
  it("teams récentes", () => {
    // pushRecentTeam : en tête, sans doublon (casse ignorée), plafonné, vide ignoré
    {
      expect(pushRecentTeam(["A", "B"], "b")).toEqual(["b", "A"]);
      expect(pushRecentTeam(["A"], "  ")).toEqual(["A"]);
      const many = Array.from({ length: MAX_RECENT_TEAMS }, (_, i) => `T${i}`);
      expect(pushRecentTeam(many, "Neuf")).toHaveLength(MAX_RECENT_TEAMS);
      expect(pushRecentTeam(many, "Neuf")[0]).toBe("Neuf");
    }
    // sanitizeRecentTeams : ignore ce qui n'est pas un texte, garde l'ordre et la 1re graphie
    {
      expect(sanitizeRecentTeams("x")).toEqual([]);
      expect(sanitizeRecentTeams(["A", 3, "", "a", "B"])).toEqual(["A", "B"]);
    }
  });
});

describe("buildTeamMenu", () => {
  it("buildTeamMenu", () => {
    // team courante : en tête et cochée, sans doublon avec les récentes
    {
      const m = buildTeamMenu("SubsPlease", ["Erai-raws", "subsplease"]);
      expect(m.currentLine).toBe("Team actuelle : SubsPlease");
      expect(m.value).toBe("SubsPlease");
      expect(m.none.checked).toBe(false);
      expect(m.teams.map((t) => [t.id, t.checked])).toEqual([["SubsPlease", true], ["Erai-raws", false]]);
      expect(m.recentHeading).toBe("Dernières utilisées");
    }
    // aucune team : « Aucune team » cochée, récentes proposées
    {
      const m = buildTeamMenu("", ["Erai-raws"]);
      expect(m.currentLine).toBe("Aucune team définie");
      expect(m.none).toEqual({ id: "", label: NO_TEAM_LABEL, checked: true });
      expect(m.value).toBe("Aucune");
      expect(m.teams.map((t) => t.checked)).toEqual([false]);
    }
    // rien à proposer : pas d'en-tête
    {
      expect(buildTeamMenu("", []).recentHeading).toBeNull();
    }
  });
});

describe("buildPreviewMenu", () => {
  it("buildPreviewMenu", () => {
    // aucune cible : copie inactive
    {
      const m = buildPreviewMenu({ targetNames: [], regenerableCount: 0 });
      expect(m.copy).toEqual({ label: "Copier le nom généré", disabled: true });
      expect(m.nameLine).toBeNull();
      expect(m.regenerate.disabled).toBe(true);
    }
    // une cible : le nom est affiché ; plusieurs : libellé pluriel
    {
      expect(buildPreviewMenu({ targetNames: ["A.mkv"], regenerableCount: 1 }).nameLine).toBe("A.mkv");
      const m = buildPreviewMenu({ targetNames: ["A.mkv", "B.mkv"], regenerableCount: 5 });
      expect(m.copy).toEqual({ label: "Copier les 2 noms générés", disabled: false });
      expect(m.nameLine).toBeNull();
      expect(m.regenerate).toEqual({ label: "Régénérer 5 noms d'après le modèle", disabled: false });
    }
    // namesToClipboard : un nom par ligne
    {
      expect(namesToClipboard(["a", "b"])).toBe("a\nb");
    }
  });
});


describe("buildLangTagsMenu", () => {
  it("buildLangTagsMenu", () => {
    // décrit la condition en clair
    {
      expect(describeLangTagWhen({})).toBe("toujours");
      expect(describeLangTagWhen({ audioLang: "fre", audioRegion: "CA", audioCount: "one" })).toBe("audio fre-CA · 1 audio");
      expect(describeLangTagWhen({ subsInclude: ["eng", "fre"], subsCount: "none" })).toBe("ST eng, fre · sans ST");
    }
    // une case par règle, valeur « actives/total »
    {
      const m = buildLangTagsMenu([
        { id: "a", enabled: true, when: { audioLang: "fre" }, tag: "VFF" },
        { id: "b", enabled: false, when: {}, tag: " " },
      ]);
      expect(m.toggles).toEqual([
        { id: "a", label: "VFF — audio fre", checked: true },
        { id: "b", label: "Sans tag — toujours", checked: false },
      ]);
      expect(m.value).toBe("1/2 active");
      expect(m.emptyLine).toBeNull();
    }
    // aucune règle
    {
      const m = buildLangTagsMenu([]);
      expect(m.value).toBe("Aucune");
      expect(m.emptyLine).toBe("Aucune règle");
    }
  });
});
