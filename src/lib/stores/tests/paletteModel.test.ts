import { describe, expect, it } from "vitest";
import { buildNavEntries, mergePaletteItems, searchNav, type NavEntry } from "../app/paletteModel";
import { NAV_ALLOWED } from "../app/navModel";
import { MENUS, WINDOW_IDS, WINDOW_NAV_KEY, openWindow, INITIAL_WINDOWS_STATE } from "../app/windowsModel";
import { ENCODING_INDEX, RENAMING_INDEX } from "../prefs/sectionsIndex";
import { SETTINGS_INDEX } from "../prefs/settingsIndex";

const t = (e: NavEntry | undefined) => e?.target;
const has = (r: NavEntry[], id: string, section?: string) =>
  r.some((e) => e.target.id === id && (section === undefined || e.target.section === section));

describe("paletteModel — recherche", () => {
  it("requête vide ou blanche : aucune destination", () => {
    expect(searchNav("")).toEqual([]);
    expect(searchNav("   ")).toEqual([]);
  });

  it("« audio » → Encodage › Audio en premier", () => {
    const r = searchNav("audio");
    expect(t(r[0])).toEqual({ id: "encoding", section: "audio" });
    expect(r[0].breadcrumb).toBe("Encodage › Audio");
  });

  it("« discord » → Paramètres › Discord en premier", () => {
    const r = searchNav("discord");
    expect(t(r[0])).toEqual({ id: "settings", section: "discord" });
  });

  it("« apercu » (sans accent) → Nommage › Aperçu", () => {
    const r = searchNav("apercu");
    expect(t(r[0])).toEqual({ id: "renaming", section: "preview" });
    expect(searchNav("APERÇU")[0]).toBe(r[0]);
  });

  it("« preréglages » ≈ « préréglages » : accents ignorés des deux côtés", () => {
    expect(has(searchNav("prereglages"), "encoding", "presets")).toBe(true);
  });

  it("un réglage mène à sa section, son ancre et (Discord) son sous-onglet", () => {
    const r = searchNav("token du bot");
    expect(t(r[0])).toEqual({ id: "settings", section: "discord", sub: "bot", anchor: "Token du bot" });
    const n = searchNav("notification erreur").find((e) => e.label === "Notification : erreur");
    expect(t(n)).toEqual({ id: "settings", section: "discord", sub: "notifs", anchor: "Erreur" });
  });

  it("un réglage de l'éditeur de préréglage porte `editor`", () => {
    const e = searchNav("conteneur de sortie").find((x) => x.label === "Conteneur de sortie");
    expect(t(e)).toEqual({ id: "encoding", section: "presets", anchor: "Format de sortie", editor: true });
  });

  it("le fil d'Ariane suit les menus : sans les groupes de la barre latérale", () => {
    const e = searchNav("conteneur de sortie").find((x) => x.label === "Conteneur de sortie");
    expect(e?.breadcrumb).toBe("Encodage › Préréglages › Conteneur");
    expect(searchNav("ordre des tags")[0].breadcrumb).toBe("Nommage › Template › Ordre des tags");
    for (const x of buildNavEntries()) expect(x.breadcrumb, x.label).not.toMatch(/(Profil|Contrôle|Règles|Résultat) ›/);
  });

  it("la limite est respectée (8 par défaut, ou celle demandée)", () => {
    expect(searchNav("a").length).toBe(8);
    expect(searchNav("a", 3)).toHaveLength(3);
    expect(searchNav("a", 1)).toHaveLength(1);
    expect(searchNav("a", 0)).toEqual([]);
    expect(searchNav("a", 500).length).toBeGreaterThan(8);
  });

  it("aucune correspondance → liste vide", () => {
    expect(searchNav("zzzzqqq")).toEqual([]);
  });

  it("plusieurs mots : tous doivent correspondre", () => {
    const r = searchNav("discord erreur");
    expect(r.length).toBeGreaterThan(0);
    for (const e of r) expect(e.target.id).toBe("settings");
  });
});

describe("paletteModel — anciens libellés conservés (mots-clés)", () => {
  // [requête, fenêtre, section attendues parmi les résultats]
  const LEGACY: [string, string, string?][] = [
    ["logs", "logs"],
    ["journal", "logs"],
    ["interface", "settings", "appearance"],
    ["animations", "settings", "appearance"],
    ["tags", "renaming", "template"],
    ["team", "renaming", "format"],
    ["groupe", "renaming", "format"],
    ["conteneur", "encoding", "presets"],
    ["audio", "encoding", "audio"],
    ["pistes", "encoding", "presets"],
    ["sous-titres", "encoding", "presets"],
    ["sous titres", "encoding", "presets"],
    ["langues", "renaming", "langtags"],
    ["a propos", "settings", "about"],
    ["à propos", "settings", "about"],
    ["tableau de bord", "stats"],
    ["renommage", "renaming"],
    ["reglages", "settings"],
  ];

  for (const [q, id, section] of LEGACY) {
    it(`« ${q} » → ${id}${section ? ` › ${section}` : ""}`, () => {
      expect(has(searchNav(q), id, section), JSON.stringify(searchNav(q).map((e) => e.breadcrumb))).toBe(true);
    });
  }

  it("« Aller à Encodage › Préréglages » et « Paramètres › Discord » fonctionnent sans entrée de réglage", () => {
    const sections = buildNavEntries().filter((e) => e.target.anchor === undefined);
    expect(sections.some((e) => e.breadcrumb === "Encodage › Préréglages" && e.target.section === "presets")).toBe(true);
    expect(sections.some((e) => e.breadcrumb === "Paramètres › Discord" && e.target.section === "discord")).toBe(true);
  });
});

describe("paletteModel — fusion actions + destinations", () => {
  it("les actions passent avant les destinations, dans leur ordre", () => {
    const dest = searchNav("audio", 2);
    const merged = mergePaletteItems(["a1", "a2"], dest);
    expect(merged.map((m) => m.kind)).toEqual(["action", "action", "nav", "nav"]);
    expect(merged[0]).toEqual({ kind: "action", action: "a1" });
  });

  it("sans action ou sans destination", () => {
    expect(mergePaletteItems([], searchNav("audio", 1))).toHaveLength(1);
    expect(mergePaletteItems(["x"], [])).toEqual([{ kind: "action", action: "x" }]);
    expect(mergePaletteItems([], [])).toEqual([]);
  });
});

describe("paletteModel — intégrité (aucune destination orpheline)", () => {
  const entries = buildNavEntries();

  it("chaque destination vise une fenêtre connue", () => {
    for (const e of entries) expect(WINDOW_IDS, e.breadcrumb).toContain(e.target.id);
  });

  it("chaque section visée existe dans NAV_ALLOWED (et Logs n'en a pas)", () => {
    for (const e of entries) {
      const { id, section } = e.target;
      const key = WINDOW_NAV_KEY[id];
      if (section === undefined) continue;
      expect(key, `${e.breadcrumb} : « ${id} » n'a pas de sections`).toBeDefined();
      expect(NAV_ALLOWED[key!], `${e.breadcrumb} : section « ${section} »`).toContain(section);
    }
  });

  it("chaque sous-onglet visé existe dans NAV_ALLOWED.settingsDiscord, et seulement pour Paramètres › Discord", () => {
    for (const e of entries) {
      const { id, section, sub } = e.target;
      if (sub === undefined) continue;
      expect([id, section], e.breadcrumb).toEqual(["settings", "discord"]);
      expect(NAV_ALLOWED.settingsDiscord, e.breadcrumb).toContain(sub);
    }
  });

  it("`editor` n'apparaît que sur Encodage › Préréglages", () => {
    for (const e of entries.filter((x) => x.target.editor)) {
      expect([e.target.id, e.target.section], e.breadcrumb).toEqual(["encoding", "presets"]);
    }
  });

  it("une entrée d'index (sans ancre) par section de chaque fenêtre", () => {
    for (const id of WINDOW_IDS) {
      const key = WINDOW_NAV_KEY[id];
      if (!key) continue;
      for (const section of NAV_ALLOWED[key]) {
        const hit = entries.filter((e) => e.target.id === id && e.target.section === section && e.target.anchor === undefined);
        expect(hit.length, `${id} › ${section}`).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("chaque fenêtre a son entrée (sans section)", () => {
    for (const id of WINDOW_IDS) {
      expect(entries.some((e) => e.target.id === id && e.target.section === undefined), id).toBe(true);
    }
  });

  it("chaque entrée de menu « fenêtre » est une destination (la visite guidée n'en est pas une)", () => {
    for (const m of MENUS) for (const me of m.entries) {
      if (me.action.kind !== "window") continue;
      const { id, section } = me.action;
      expect(entries.some((e) => e.target.id === id && e.target.section === section && e.target.anchor === undefined), me.label).toBe(true);
    }
    expect(entries.some((e) => e.label === "Visite guidée")).toBe(false);
  });

  it("les 3 index sont repris en entier, avec la même ancre que goToEntry (anchor ?? label)", () => {
    const count = (id: string) => entries.filter((e) => e.target.id === id && e.target.anchor !== undefined).length;
    expect(count("encoding")).toBe(ENCODING_INDEX.length);
    expect(count("renaming")).toBe(RENAMING_INDEX.length);
    expect(count("settings")).toBe(SETTINGS_INDEX.length);
    for (const s of SETTINGS_INDEX) {
      expect(entries.some((e) => e.target.id === "settings" && e.target.section === s.tab && e.target.anchor === (s.anchor ?? s.label)), s.label).toBe(true);
    }
  });

  it("libellé, fil d'Ariane et mots-clés sont des chaînes non vides (sauf mots-clés optionnels)", () => {
    for (const e of entries) {
      expect(e.label.trim(), e.breadcrumb).not.toBe("");
      expect(e.breadcrumb.trim(), e.label).not.toBe("");
      expect(typeof e.keywords).toBe("string");
      if (e.target.anchor !== undefined) expect(e.target.anchor.trim(), e.label).not.toBe("");
    }
  });

  it("toute destination est acceptée par openWindow : section / sous-onglet retenus, rien d'ignoré", () => {
    for (const e of entries) {
      const s = openWindow(INITIAL_WINDOWS_STATE, { ...e.target });
      expect(s.current?.id, e.breadcrumb).toBe(e.target.id);
      expect(s.current?.section, e.breadcrumb).toBe(e.target.section);
    }
  });
});
