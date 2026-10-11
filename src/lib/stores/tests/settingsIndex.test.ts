import { describe, it, expect } from "vitest";
import { SETTINGS_INDEX, searchSettings, norm } from "../prefs/settingsIndex";

describe("norm", () => {
  it("retire les accents et la casse", () => {
    expect(norm("Éteindre À Propos")).toBe("eteindre a propos");
  });
});

describe("searchSettings", () => {
  it("renvoie [] pour une requête vide ou blanche", () => {
    expect(searchSettings("")).toEqual([]);
    expect(searchSettings("   ")).toEqual([]);
  });

  it("ignore les accents : « resume » trouve la notification Résumé", () => {
    const r = searchSettings("resume");
    expect(r.some((e) => e.label.includes("résumé"))).toBe(true);
  });

  it("exige tous les mots (ET), dans n'importe quel ordre", () => {
    const r = searchSettings("token bot");
    expect(r[0].label).toBe("Token du bot");
    expect(searchSettings("token zzzzz")).toEqual([]);
  });

  it("trouve via les mots-clés (synonymes)", () => {
    expect(searchSettings("accent")[0].label).toBe("Couleur primaire");
    expect(searchSettings("backup")[0].tab).toBe("transfer");
  });

  it("place un libellé qui commence par le mot avant un simple mot-clé", () => {
    const r = searchSettings("couleur");
    expect(r.slice(0, 2).map((e) => e.label)).toEqual(["Couleur primaire", "Couleur de fond"]);
  });

  it("respecte la limite", () => {
    expect(searchSettings("discord", 3).length).toBe(3);
  });

  it("chaque entrée Discord a un sous-onglet, les autres non", () => {
    for (const e of SETTINGS_INDEX) {
      if (e.tab === "discord") expect(e.sub).toBeDefined();
      else expect(e.sub).toBeUndefined();
    }
  });

  it("les réglages d'animation sont trouvables dans l'onglet Animations", () => {
    for (const q of ["vitesse globale", "défilement fluide", "effets de survol", "pulsants", "clignotement", "menus contextuels", "barres de progression"]) {
      const r = searchSettings(q);
      expect(r.length).toBeGreaterThan(0);
      expect(r[0].tab).toBe("animations");
    }
  });

  it("les réglages des bulles sont dans l'onglet Notifications, plus dans Interface", () => {
    const bubbles = SETTINGS_INDEX.filter((e) => e.label.startsWith("Notifications :") && !e.label.startsWith("Notifications : animations"));
    expect(bubbles.length).toBe(4);
    for (const e of bubbles) {
      expect(e.tab).toBe("notifications");
      expect(e.section).toBe("Notifications");
    }
    expect(searchSettings("durée d'affichage")[0].tab).toBe("notifications");
  });

  it("les animations des notifications ont quitté Interface › Notifications", () => {
    const toastAnim = SETTINGS_INDEX.filter((e) => e.label.startsWith("Notifications : animations"));
    expect(toastAnim.length).toBe(1);
    expect(toastAnim[0].tab).toBe("animations");
  });
});
