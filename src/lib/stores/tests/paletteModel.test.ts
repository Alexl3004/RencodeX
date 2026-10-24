import { describe, expect, it } from "vitest";
import { buildNavEntries, mergePaletteItems, searchNav, type NavEntry } from "../app/paletteModel";
import { NAV_ALLOWED } from "../app/navModel";
import { MENUS, WINDOW_IDS, isWindowId, openWindow, INITIAL_WINDOWS_STATE } from "../app/windowsModel";
import { ENCODING_INDEX, RENAMING_INDEX } from "../prefs/sectionsIndex";
import { SETTINGS_INDEX } from "../prefs/settingsIndex";

const t = (e: NavEntry | undefined) => e?.target;
const has = (r: NavEntry[], id: string) => r.some((e) => e.target.id === id);

/** Destinations « section » : sans ancre (une par WindowId). */
const sectionsOnly = (es: NavEntry[]) => es.filter((e) => e.target.anchor === undefined);

describe("paletteModel — recherche", () => {
  it("requête vide ou blanche : aucune destination", () => {
    expect(searchNav("")).toEqual([]);
    expect(searchNav("   ")).toEqual([]);
  });

  it("« audio » → Encodage › Règles audio en premier", () => {
    const r = searchNav("audio");
    expect(t(r[0])).toEqual({ id: "encoding-audio" });
    expect(r[0].breadcrumb).toBe("Encodage › Règles audio");
  });

  it("« discord » → Paramètres › Bot Discord en premier", () => {
    expect(t(searchNav("discord")[0])).toEqual({ id: "settings-discord" });
  });

  it("« apercu » (sans accent) → Nommage › Aperçu des noms générés", () => {
    const r = searchNav("apercu");
    expect(t(r[0])).toEqual({ id: "renaming-preview" });
    expect(searchNav("APERÇU")[0]).toBe(r[0]);
  });

  it("« preréglages » ≈ « préréglages » : accents ignorés des deux côtés", () => {
    expect(has(searchNav("prereglages"), "encoding-presets")).toBe(true);
  });

  it("un réglage mène à SA section (un id), son ancre et (Discord) son sous-onglet", () => {
    const r = searchNav("token du bot");
    expect(t(r[0])).toEqual({ id: "settings-discord", sub: "bot", anchor: "Token du bot" });
    const n = searchNav("notification erreur").find((e) => e.label === "Notification : erreur");
    expect(t(n)).toEqual({ id: "settings-discord", sub: "notifs", anchor: "Erreur" });
    const c = searchNav("chemin vers ffmpeg").find((e) => e.label === "Chemin vers ffmpeg.exe");
    expect(t(c)).toEqual({ id: "settings-ffmpeg", anchor: "Chemin vers ffmpeg.exe" });
  });

  it("un réglage de l'éditeur de préréglage porte `editor`", () => {
    const e = searchNav("conteneur de sortie").find((x) => x.label === "Conteneur de sortie");
    expect(t(e)).toEqual({ id: "encoding-preset-editor", anchor: "Format de sortie", editor: true });
  });

  it("le fil d'Ariane suit les menus : sans les groupes de la barre latérale", () => {
    const e = searchNav("conteneur de sortie").find((x) => x.label === "Conteneur de sortie");
    expect(e?.breadcrumb).toBe("Encodage › Préréglages d'encodage › Conteneur");
    expect(searchNav("ordre des tags")[0].breadcrumb).toBe("Nommage › Modèle du nom › Ordre des tags");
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
    for (const e of r) expect(e.target.id).toBe("settings-discord");
  });
});

describe("paletteModel — anciens libellés conservés (mots-clés)", () => {
  // [requête, section (WindowId) attendue parmi les résultats]
  const LEGACY: [string, string][] = [
    ["logs", "logs"],
    ["journal", "logs"],
    ["console", "logs"],
    ["interface", "settings-appearance"],
    ["animations", "settings-appearance"],
    ["tags", "renaming-template"],
    ["team", "renaming-format-team"],
    ["groupe", "renaming-format-team"],
    ["conteneur", "encoding-preset-editor"],
    ["audio", "encoding-audio"],
    ["pistes", "encoding-preset-editor"],
    ["sous-titres", "encoding-preset-editor"],
    ["sous titres", "encoding-preset-editor"],
    ["langues", "renaming-langtags"],
    ["a propos", "help-about"],
    ["à propos", "help-about"],
    ["changelog", "help-changelog"],
    ["visite", "help-tour"],
    ["tableau de bord", "stats-encoding"],
    ["renommage", "renaming-template"],
    ["reglages", "settings-appearance"],
    ["chemins", "settings-paths"],
    ["historique", "stats-history"],
    ["fichiers", "stats-files"],
  ];

  for (const [q, id] of LEGACY) {
    it(`« ${q} » → ${id}`, () => {
      expect(has(searchNav(q, 500), id), JSON.stringify(searchNav(q).map((e) => e.breadcrumb))).toBe(true);
    });
  }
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

describe("paletteModel — destinations = une par section (WindowId)", () => {
  const entries = buildNavEntries();

  it("exactement une destination « section » par WindowId (23), pas de destination multi-section", () => {
    const sections = sectionsOnly(entries);
    expect(sections.map((e) => e.target.id).sort()).toEqual([...WINDOW_IDS].sort());
    for (const e of sections) expect(e.target, e.breadcrumb).toEqual({ id: e.target.id }); // ni `section`, ni ancre
  });

  it("aucune destination ne vise un ancien id de groupe, ni ne porte de `section`", () => {
    for (const e of entries) {
      expect(["encoding", "renaming", "stats", "settings", "about"], e.breadcrumb).not.toContain(e.target.id);
      expect(e.target, e.breadcrumb).not.toHaveProperty("section");
    }
  });

  it("chaque destination vise un WindowId connu", () => {
    for (const e of entries) expect(isWindowId(e.target.id), e.breadcrumb).toBe(true);
  });

  it("chaque entrée de menu est une destination, au même libellé et fil d'Ariane (« Menu › Entrée »)", () => {
    for (const m of MENUS) for (const me of m.entries) {
      const hit = sectionsOnly(entries).find((e) => e.target.id === me.windowId);
      expect(hit, me.label).toBeDefined();
      expect(hit!.label).toBe(me.label);
      expect(hit!.breadcrumb).toBe(`${m.label} › ${me.label}`);
    }
  });

  it("Logs : une destination, sans menu", () => {
    const logs = sectionsOnly(entries).filter((e) => e.target.id === "logs");
    expect(logs).toHaveLength(1);
    expect(logs[0].label).toBe("Logs");
  });

  it("aucune destination « Encodage », « Nommage », « Statistiques » ou « Paramètres » seule (fenêtre de groupe)", () => {
    const groups = new Set(["Encodage", "Nommage", "Statistiques", "Paramètres"]);
    for (const e of sectionsOnly(entries)) expect(groups.has(e.breadcrumb), e.breadcrumb).toBe(false);
  });

  it("« À propos » n'apparaît qu'une fois, « Journal des modifications » vise sa propre section", () => {
    expect(entries.filter((e) => e.label === "À propos")).toHaveLength(1);
    expect(entries.filter((e) => e.label === "Journal des modifications")).toHaveLength(1);
    expect(t(entries.find((e) => e.label === "Journal des modifications"))).toEqual({ id: "help-changelog" });
  });

  it("chaque sous-onglet visé existe dans NAV_ALLOWED.settingsDiscord, et seulement pour settings-discord", () => {
    for (const e of entries) {
      const { id, sub } = e.target;
      if (sub === undefined) continue;
      expect(id, e.breadcrumb).toBe("settings-discord");
      expect(NAV_ALLOWED.settingsDiscord, e.breadcrumb).toContain(sub);
    }
  });

  it("`editor` n'apparaît que sur encoding-preset-editor", () => {
    for (const e of entries.filter((x) => x.target.editor)) expect(e.target.id, e.breadcrumb).toBe("encoding-preset-editor");
  });

  it("les 3 index sont repris en entier, chaque ligne sur la fenêtre de SA section, avec l'ancre de goToEntry (anchor ?? label)", () => {
    const withAnchor = (ids: readonly string[]) => entries.filter((e) => ids.includes(e.target.id) && e.target.anchor !== undefined);
    expect(withAnchor(["encoding-presets", "encoding-preset-editor", "encoding-auto-assign", "encoding-audio", "encoding-verify"]).length).toBe(ENCODING_INDEX.length);
    expect(withAnchor(["renaming-template", "renaming-langtags", "renaming-format-team", "renaming-exclusions", "renaming-preview"]).length).toBe(RENAMING_INDEX.length);
    const settingsIds = WINDOW_IDS.filter((i) => i.startsWith("settings-"));
    expect(withAnchor(settingsIds).length).toBe(SETTINGS_INDEX.length + 0);
    for (const s of SETTINGS_INDEX) {
      expect(entries.some((e) => e.target.id === s.window && e.target.anchor === (s.anchor ?? s.label)), s.label).toBe(true);
    }
    for (const x of ENCODING_INDEX) {
      expect(entries.some((e) => e.target.id === x.window && e.target.anchor === (x.anchor ?? x.label)), x.label).toBe(true);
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

  it("toute destination (hors visite guidée) est acceptée par openWindow : même id retenu, sous-onglet conservé", () => {
    for (const e of entries) {
      if (e.target.id === "help-tour") continue; // recouvrement : lancé par le store, pas monté par openWindow
      const s = openWindow(INITIAL_WINDOWS_STATE, { ...e.target });
      expect(s.current?.id, e.breadcrumb).toBe(e.target.id);
      expect(s.current?.sub, e.breadcrumb).toBe(e.target.sub);
    }
  });
});
