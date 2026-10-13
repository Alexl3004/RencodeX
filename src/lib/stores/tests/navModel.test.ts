import { describe, it, expect } from "vitest";
import { restoreNav, NAV_DEFAULTS } from "../app/navModel";

describe("restoreNav", () => {
  it("rien de sauvegardé → valeurs par défaut", () => {
    expect(restoreNav(null)).toEqual(NAV_DEFAULTS);
  });

  it("restaure les sous-onglets valides", () => {
    const raw = JSON.stringify({ settings: "discord", settingsDiscord: "notifs", dashboardPeriod: "7d" });
    expect(restoreNav(raw)).toEqual({
      ...NAV_DEFAULTS, settings: "discord", settingsDiscord: "notifs", dashboardPeriod: "7d",
    });
  });

  it("identifiant inconnu → défaut pour cette clé seulement", () => {
    const raw = JSON.stringify({ settings: "disparu", encoding: "audio" });
    const r = restoreNav(raw);
    expect(r.settings).toBe(NAV_DEFAULTS.settings);
    expect(r.encoding).toBe("audio");
  });

  it("ancien onglet « video » (supprimé) → onglet par défaut", () => {
    const r = restoreNav(JSON.stringify({ encoding: "video" }));
    expect(r.encoding).toBe(NAV_DEFAULTS.encoding);
  });

  it("JSON corrompu ou type inattendu → défauts", () => {
    expect(restoreNav("{pas du json")).toEqual(NAV_DEFAULTS);
    expect(restoreNav("42")).toEqual(NAV_DEFAULTS);
    expect(restoreNav(JSON.stringify({ settings: 3 }))).toEqual(NAV_DEFAULTS);
  });

  it("ignore les clés inconnues", () => {
    expect(restoreNav(JSON.stringify({ autre: "x" }))).toEqual(NAV_DEFAULTS);
  });

  it("conserve l'onglet Paramètres › Notifications", () => {
    expect(restoreNav(JSON.stringify({ settings: "notifications" })).settings).toBe("notifications");
  });

  it("conserve l'onglet Paramètres › Animations", () => {
    expect(restoreNav(JSON.stringify({ settings: "animations" })).settings).toBe("animations");
  });
});