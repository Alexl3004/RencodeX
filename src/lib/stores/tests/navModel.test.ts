import { describe, expect, it } from "vitest";
import { NAV_ALLOWED, NAV_DEFAULTS, NAV_LEGACY, restoreNav } from "../app/navModel";

const saved = (o: Record<string, unknown>) => JSON.stringify(o);

describe("navModel — identifiants autorisés", () => {
  it("Renommage : Tags et Groupe n'existent plus", () => {
    expect(NAV_ALLOWED.renaming).toEqual(["langtags", "template", "format", "groups", "preview"]);
  });

  it("Encodage : Sous-titres et Pistes n'existent plus (groupes de Préréglages)", () => {
    expect(NAV_ALLOWED.encoding).toEqual(["presets", "audio", "verify"]);
  });

  it("plus de clé encodingTracks", () => {
    expect("encodingTracks" in NAV_DEFAULTS).toBe(false);
    expect("encodingTracks" in NAV_ALLOWED).toBe(false);
  });

  it("chaque valeur par défaut est autorisée", () => {
    for (const k of Object.keys(NAV_DEFAULTS) as (keyof typeof NAV_DEFAULTS)[]) {
      expect(NAV_ALLOWED[k]).toContain(NAV_DEFAULTS[k]);
    }
  });

  it("chaque cible de migration est un identifiant autorisé, et aucun ancien id n'est encore autorisé", () => {
    for (const [key, map] of Object.entries(NAV_LEGACY) as [keyof typeof NAV_ALLOWED, Record<string, string>][]) {
      for (const [old, now] of Object.entries(map)) {
        expect(NAV_ALLOWED[key], `${key}.${old} → ${now}`).toContain(now);
        expect(NAV_ALLOWED[key], `${key}.${old} ne doit plus être autorisé`).not.toContain(old);
      }
    }
  });
});

describe("navModel — migration des onglets supprimés", () => {
  it.each([
    ["renaming", "tags", "template"],
    ["renaming", "team", "format"],
    ["encoding", "subtitles", "presets"],
    ["encoding", "tracks", "presets"],
    ["encoding", "container", "presets"],
    ["encoding", "languages", "presets"],
    ["encoding", "defaultAudio", "presets"],
    ["encoding", "defaultSubs", "presets"],
  ])("%s « %s » → « %s »", (key, old, now) => {
    expect(restoreNav(saved({ [key]: old }))[key as "renaming" | "encoding"]).toBe(now);
  });

  it("ne touche pas aux autres clés lors de la migration", () => {
    const out = restoreNav(saved({ renaming: "tags", encoding: "subtitles", settings: "ffmpeg", dashboard: "historique" }));
    expect(out.renaming).toBe("template");
    expect(out.encoding).toBe("presets");
    expect(out.settings).toBe("ffmpeg");
    expect(out.dashboard).toBe("historique");
  });

  it("l'ancienne clé encodingTracks est ignorée sans erreur", () => {
    const out = restoreNav(saved({ encoding: "tracks", encodingTracks: "defaultSubs" }));
    expect(out.encoding).toBe("presets");
    expect("encodingTracks" in out).toBe(false);
  });

  it.each(["langtags", "template", "format", "groups", "preview"])("Renommage : conserve l'onglet valide « %s »", (tab) => {
    expect(restoreNav(saved({ renaming: tab })).renaming).toBe(tab);
  });

  it.each(["presets", "audio", "verify"])("Encodage : conserve l'onglet valide « %s »", (tab) => {
    expect(restoreNav(saved({ encoding: tab })).encoding).toBe(tab);
  });

  it("idempotent : relire sa propre sortie ne change rien (tous les anciens ids)", () => {
    const olds = ["tags", "team", "subtitles", "tracks", "container", "languages", "defaultAudio", "defaultSubs", "nope", ""];
    for (const r of olds) {
      for (const e of olds) {
        const once = restoreNav(saved({ renaming: r, encoding: e }));
        const twice = restoreNav(saved(once));
        expect(twice).toEqual(once);
        expect(NAV_ALLOWED.renaming).toContain(once.renaming);
        expect(NAV_ALLOWED.encoding).toContain(once.encoding);
      }
    }
  });

  it("stockage complet d'une ancienne version : tout est valide après migration", () => {
    const legacy = saved({
      renaming: "team", encoding: "tracks", encodingTracks: "defaultAudio",
      dashboard: "fichiers", dashboardPeriod: "7d", settings: "discord", settingsDiscord: "notifs",
    });
    const out = restoreNav(legacy);
    for (const k of Object.keys(NAV_DEFAULTS) as (keyof typeof NAV_DEFAULTS)[]) {
      expect(NAV_ALLOWED[k]).toContain(out[k]);
    }
    expect(out).toMatchObject({ renaming: "format", encoding: "presets", dashboard: "fichiers", settings: "discord", settingsDiscord: "notifs" });
  });

  it("valeur inconnue, JSON invalide ou absent : défaut", () => {
    expect(restoreNav(saved({ encoding: "nope" })).encoding).toBe(NAV_DEFAULTS.encoding);
    expect(restoreNav(saved({ renaming: 42 })).renaming).toBe(NAV_DEFAULTS.renaming);
    expect(restoreNav("{oops").encoding).toBe(NAV_DEFAULTS.encoding);
    expect(restoreNav("null").renaming).toBe(NAV_DEFAULTS.renaming);
    expect(restoreNav(null).renaming).toBe("template");
  });
});

describe("navModel — Paramètres : Interface + Animations → Apparence", () => {
  it("« appearance » remplace « interface » et « animations », valeur par défaut comprise", () => {
    expect(NAV_ALLOWED.settings).toContain("appearance");
    expect(NAV_ALLOWED.settings).not.toContain("interface");
    expect(NAV_ALLOWED.settings).not.toContain("animations");
    expect(NAV_DEFAULTS.settings).toBe("appearance");
  });

  it("migre l'ancienne mémoire interface / animations vers appearance", () => {
    expect(restoreNav(saved({ settings: "interface" })).settings).toBe("appearance");
    expect(restoreNav(saved({ settings: "animations" })).settings).toBe("appearance");
  });

  it("lot 7 : l'ancien onglet « about » de Paramètres migre vers appearance", () => {
    expect(NAV_LEGACY.settings?.about).toBe("appearance");
    expect(restoreNav(saved({ settings: "about" })).settings).toBe("appearance");
    expect(NAV_ALLOWED.settings).not.toContain("about");
    // Les autres clés mémorisées ne bougent pas.
    expect(restoreNav(saved({ settings: "about", encoding: "audio", settingsDiscord: "notifs" })))
      .toMatchObject({ settings: "appearance", encoding: "audio", settingsDiscord: "notifs" });
  });

  it("ne touche pas aux autres onglets des Paramètres, ni aux autres clés", () => {
    expect(restoreNav(saved({ settings: "ffmpeg", encoding: "audio" }))).toMatchObject({ settings: "ffmpeg", encoding: "audio" });
    expect(restoreNav(saved({ settings: "animations", settingsDiscord: "notifs", dashboard: "fichiers" })))
      .toMatchObject({ settings: "appearance", settingsDiscord: "notifs", dashboard: "fichiers" });
  });

  it("idempotent : relire sa propre sortie ne change rien", () => {
    const once = restoreNav(saved({ settings: "animations" }));
    expect(restoreNav(saved(once))).toEqual(once);
  });
});
