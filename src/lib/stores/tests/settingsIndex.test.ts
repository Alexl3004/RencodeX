import { describe, expect, it } from "vitest";
import { SETTINGS_INDEX, norm, searchSettings } from "../prefs/settingsIndex";
import { NAV_ALLOWED } from "../app/navModel";

// Sources Svelte lues en texte brut : garde-fou « aucune ancre orpheline » pour l'onglet Apparence
// (ex-Interface + ex-Animations) — chaque ancre doit exister dans un composant de la page.
const raw = import.meta.glob<string>(["/src/ui/setting/Appearance*.svelte", "/src/ui/setting/ThemePicker.svelte"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Texte de tous les composants de la page Apparence, sans commentaires (un commentaire ne rend aucun texte). */
const appearanceSource = norm(
  Object.values(raw)
    .map((src) => src.replace(/<!--[\s\S]*?-->/g, "").replace(/^\s*\/\/.*$/gm, ""))
    .join("\n"),
);

const appearance = SETTINGS_INDEX.filter((e) => e.tab === "appearance");

describe("settingsIndex — onglet Apparence", () => {
  it("plus aucune entrée vers les anciens onglets interface / animations", () => {
    for (const e of SETTINGS_INDEX) expect(["interface", "animations"]).not.toContain(e.tab);
  });

  it("chaque entrée vise un onglet autorisé (NAV_ALLOWED.settings)", () => {
    for (const e of SETTINGS_INDEX) expect(NAV_ALLOWED.settings, `${e.tab} / ${e.label}`).toContain(e.tab);
    expect(appearance.length).toBeGreaterThan(0);
  });

  it("aucune ancre orpheline : le texte visé existe dans la page Apparence", () => {
    expect(Object.keys(raw).length).toBeGreaterThanOrEqual(5);
    for (const e of appearance) {
      expect(appearanceSource, `« ${e.label} » : ancre « ${e.anchor ?? e.label} »`).toContain(norm(e.anchor ?? e.label));
    }
  });

  it("aucun doublon exact (onglet + libellé)", () => {
    const keys = SETTINGS_INDEX.map((e) => `${e.tab}|${e.sub ?? ""}|${e.label}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("sections « Apparence › … » ; les anciennes lignes d'animation sont sous « Apparence › Animations »", () => {
    for (const e of appearance) expect(e.section.startsWith("Apparence")).toBe(true);
    const anim = appearance.filter((e) => e.keywords?.startsWith("animations"));
    expect(anim.length).toBeGreaterThanOrEqual(12);
    for (const e of anim) expect(e.section).toBe("Apparence › Animations");
  });

  it("lot 7 : plus d'entrée « Navigation globale » / « Navigation des pages » / « Barre latérale », ni de groupe « Navigation »", () => {
    const gone = ["navigation globale", "navigation des pages", "barre laterale"];
    for (const e of SETTINGS_INDEX) {
      expect(gone, `${e.tab} / ${e.label}`).not.toContain(norm(e.label));
      expect(e.section, `${e.tab} / ${e.label}`).not.toBe("Apparence › Navigation");
    }
  });

  it("lot 7 : plus d'entrée « À propos » dans Paramètres (fenêtre du menu Aide)", () => {
    for (const e of SETTINGS_INDEX) expect(e.tab as string).not.toBe("about");
    expect(NAV_ALLOWED.settings).not.toContain("about");
  });
});

describe("settingsIndex — anciens libellés encore trouvables", () => {
  const first = (q: string) => searchSettings(q, 20).map((e) => `${e.tab}:${e.label}`);

  it("« interface » retrouve les réglages d'apparence", () => {
    const hits = first("interface");
    expect(hits).toContain("appearance:Taille de l'interface");
    expect(hits).toContain("appearance:Densité");
    expect(hits.every((h) => !h.startsWith("interface:"))).toBe(true);
  });

  it("« animations » retrouve les réglages d'animation, tous dans Apparence", () => {
    const res = searchSettings("animations", 30);
    expect(res.length).toBeGreaterThan(8);
    expect(res.every((e) => e.tab === "appearance")).toBe(true);
  });

  it("« vitesse animations » → Vitesse globale", () => {
    expect(searchSettings("vitesse animations", 3)[0]?.label).toBe("Vitesse globale des animations");
  });

  it("« navigation globale » / « sidebar » ne renvoient plus vers un réglage supprimé", () => {
    const labels = [...searchSettings("navigation globale", 20), ...searchSettings("sidebar", 20)].map((e) => e.label);
    expect(labels).not.toContain("Navigation des pages");
    expect(labels).not.toContain("Barre latérale");
  });
});
