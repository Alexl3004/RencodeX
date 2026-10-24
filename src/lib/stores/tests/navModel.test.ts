import { describe, expect, it } from "vitest";
import { NAV_ALLOWED, NAV_DEFAULTS, NAV_KEY, restoreNav, type NavState } from "../app/navModel";

const saved = (o: Record<string, unknown>) => JSON.stringify(o);
const keys = Object.keys(NAV_DEFAULTS) as (keyof NavState)[];

describe("navModel — état mémorisé réduit aux sous-états d'UNE fenêtre", () => {
  it("seules restent la période des Statistiques et la vue Discord (plus aucun onglet multi-sections)", () => {
    expect(keys.sort()).toEqual(["dashboardPeriod", "settingsDiscord"]);
    expect(Object.keys(NAV_ALLOWED).sort()).toEqual(["dashboardPeriod", "settingsDiscord"]);
    for (const old of ["renaming", "encoding", "dashboard", "settings", "encodingTracks"]) {
      expect(old in NAV_DEFAULTS, old).toBe(false);
      expect(old in NAV_ALLOWED, old).toBe(false);
    }
  });

  it("identifiants autorisés", () => {
    expect(NAV_ALLOWED.dashboardPeriod).toEqual(["7d", "30d", "all"]);
    expect(NAV_ALLOWED.settingsDiscord).toEqual(["bot", "notifs"]);
  });

  it("chaque valeur par défaut est autorisée, sans doublon", () => {
    for (const k of keys) {
      expect(NAV_ALLOWED[k]).toContain(NAV_DEFAULTS[k]);
      expect(new Set(NAV_ALLOWED[k]).size, k).toBe(NAV_ALLOWED[k].length);
    }
  });

  it("la clé de stockage est inchangée (les préférences existantes restent lisibles)", () => {
    expect(NAV_KEY).toBe("rencodex.navMemory");
  });
});

describe("navModel — restoreNav", () => {
  it.each(["7d", "30d", "all"])("conserve la période valide « %s »", (p) => {
    expect(restoreNav(saved({ dashboardPeriod: p })).dashboardPeriod).toBe(p);
  });

  it.each(["bot", "notifs"])("conserve la vue Discord valide « %s »", (v) => {
    expect(restoreNav(saved({ settingsDiscord: v })).settingsDiscord).toBe(v);
  });

  it("valeur inconnue, de mauvais type, JSON invalide ou absent : défaut", () => {
    expect(restoreNav(saved({ settingsDiscord: "nope" })).settingsDiscord).toBe(NAV_DEFAULTS.settingsDiscord);
    expect(restoreNav(saved({ dashboardPeriod: 42 })).dashboardPeriod).toBe(NAV_DEFAULTS.dashboardPeriod);
    expect(restoreNav("{oops")).toEqual(NAV_DEFAULTS);
    expect(restoreNav("null")).toEqual(NAV_DEFAULTS);
    expect(restoreNav("[]")).toEqual(NAV_DEFAULTS);
    expect(restoreNav(null)).toEqual(NAV_DEFAULTS);
  });

  it("stockage d'une ancienne version : les anciennes clés d'onglets sont ignorées, les clés valides gardées", () => {
    const legacy = saved({
      renaming: "team", encoding: "tracks", encodingTracks: "defaultAudio",
      dashboard: "fichiers", dashboardPeriod: "7d", settings: "about", settingsDiscord: "notifs",
    });
    const out = restoreNav(legacy);
    expect(out).toEqual({ dashboardPeriod: "7d", settingsDiscord: "notifs" });
    for (const old of ["renaming", "encoding", "encodingTracks", "dashboard", "settings"]) expect(old in out, old).toBe(false);
  });

  it("idempotent : relire sa propre sortie ne change rien", () => {
    const once = restoreNav(saved({ renaming: "tags", dashboardPeriod: "30d", settingsDiscord: "zzz" }));
    expect(restoreNav(saved(once))).toEqual(once);
  });
});
