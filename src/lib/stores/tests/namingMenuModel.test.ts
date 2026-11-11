import { describe, it, expect } from "vitest";
import {
  MAX_RECENT_TEAMS, NO_TEAM_LABEL, TEMPLATE_TOGGLE_LABEL, buildFormatMenu, buildLangTagsMenu, describeLangTagWhen, buildPreviewMenu, buildTeamMenu, buildTemplateMenu,
  ellipsize, namesToClipboard, pushRecentTeam, sanitizeRecentTeams,
} from "../app/namingMenuModel";

const TPL = { movie: "{title} {year} {team}", series: "{title} {se} {audio}", anime: "{title} {se}" };

describe("buildFormatMenu", () => {
  it("quatre groupes de radios, un seul coché par groupe", () => {
    const m = buildFormatMenu({ titleCase: "title", resolutionCase: "lower", tagSeparator: ".", yearFormat: "plain" });
    expect(m.groups.map((g) => g.id)).toEqual(["title", "resolution", "separator", "year"]);
    expect(m.groups.map((g) => g.radios.filter((r) => r.checked).map((r) => r.id))).toEqual([["title"], ["lower"], ["."], ["plain"]]);
    expect(m.groups[1].radios.map((r) => r.label)).toEqual(["1080P", "1080p"]);
  });
});

describe("buildTemplateMenu", () => {
  it("modèle personnalisé inactif : tags, gabarits marqués inactifs", () => {
    const m = buildTemplateMenu({ useTemplate: false, templates: TPL, activeKind: null });
    expect(m.toggle).toEqual({ label: TEMPLATE_TOGGLE_LABEL, checked: false });
    expect(m.value).toBe("Tags");
    expect(m.heading).toBe("Gabarits (inactif)");
    expect(m.lines.map((l) => l.kind)).toEqual(["movie", "series", "anime"]);
    expect(m.lines[0].label).toBe("Film : {title} {year} {team}");
  });

  it("un fichier ciblé : seul son gabarit est affiché", () => {
    const m = buildTemplateMenu({ useTemplate: true, templates: TPL, activeKind: "anime" });
    expect(m.toggle.checked).toBe(true);
    expect(m.value).toBe("Gabarit");
    expect(m.heading).toBe("Gabarit anime");
    expect(m.lines).toEqual([{ kind: "anime", label: "{title} {se}" }]);
  });
});

describe("ellipsize", () => {
  it("tronque et normalise les espaces", () => {
    expect(ellipsize("a   b", 10)).toBe("a b");
    expect(ellipsize("abcdefghij", 5)).toBe("abcd…");
  });
});

describe("teams récentes", () => {
  it("pushRecentTeam : en tête, sans doublon (casse ignorée), plafonné, vide ignoré", () => {
    expect(pushRecentTeam(["A", "B"], "b")).toEqual(["b", "A"]);
    expect(pushRecentTeam(["A"], "  ")).toEqual(["A"]);
    const many = Array.from({ length: MAX_RECENT_TEAMS }, (_, i) => `T${i}`);
    expect(pushRecentTeam(many, "Neuf")).toHaveLength(MAX_RECENT_TEAMS);
    expect(pushRecentTeam(many, "Neuf")[0]).toBe("Neuf");
  });

  it("sanitizeRecentTeams : ignore ce qui n'est pas un texte, garde l'ordre et la 1re graphie", () => {
    expect(sanitizeRecentTeams("x")).toEqual([]);
    expect(sanitizeRecentTeams(["A", 3, "", "a", "B"])).toEqual(["A", "B"]);
  });
});

describe("buildTeamMenu", () => {
  it("team courante : en tête et cochée, sans doublon avec les récentes", () => {
    const m = buildTeamMenu("SubsPlease", ["Erai-raws", "subsplease"]);
    expect(m.currentLine).toBe("Team actuelle : SubsPlease");
    expect(m.value).toBe("SubsPlease");
    expect(m.none.checked).toBe(false);
    expect(m.teams.map((t) => [t.id, t.checked])).toEqual([["SubsPlease", true], ["Erai-raws", false]]);
    expect(m.recentHeading).toBe("Dernières utilisées");
  });

  it("aucune team : « Aucune team » cochée, récentes proposées", () => {
    const m = buildTeamMenu("", ["Erai-raws"]);
    expect(m.currentLine).toBe("Aucune team définie");
    expect(m.none).toEqual({ id: "", label: NO_TEAM_LABEL, checked: true });
    expect(m.value).toBe("Aucune");
    expect(m.teams.map((t) => t.checked)).toEqual([false]);
  });

  it("rien à proposer : pas d'en-tête", () => {
    expect(buildTeamMenu("", []).recentHeading).toBeNull();
  });
});

describe("buildPreviewMenu", () => {
  it("aucune cible : copie inactive", () => {
    const m = buildPreviewMenu({ targetNames: [], regenerableCount: 0 });
    expect(m.copy).toEqual({ label: "Copier le nom généré", disabled: true });
    expect(m.nameLine).toBeNull();
    expect(m.regenerate.disabled).toBe(true);
  });

  it("une cible : le nom est affiché ; plusieurs : libellé pluriel", () => {
    expect(buildPreviewMenu({ targetNames: ["A.mkv"], regenerableCount: 1 }).nameLine).toBe("A.mkv");
    const m = buildPreviewMenu({ targetNames: ["A.mkv", "B.mkv"], regenerableCount: 5 });
    expect(m.copy).toEqual({ label: "Copier les 2 noms générés", disabled: false });
    expect(m.nameLine).toBeNull();
    expect(m.regenerate).toEqual({ label: "Régénérer 5 noms d'après le modèle", disabled: false });
  });

  it("namesToClipboard : un nom par ligne", () => {
    expect(namesToClipboard(["a", "b"])).toBe("a\nb");
  });
});


describe("buildLangTagsMenu", () => {
  it("décrit la condition en clair", () => {
    expect(describeLangTagWhen({})).toBe("toujours");
    expect(describeLangTagWhen({ audioLang: "fre", audioRegion: "CA", audioCount: "one" })).toBe("audio fre-CA · 1 audio");
    expect(describeLangTagWhen({ subsInclude: ["eng", "fre"], subsCount: "none" })).toBe("ST eng, fre · sans ST");
  });
  it("une case par règle, valeur « actives/total »", () => {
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
  });
  it("aucune règle", () => {
    const m = buildLangTagsMenu([]);
    expect(m.value).toBe("Aucune");
    expect(m.emptyLine).toBe("Aucune règle");
  });
});
