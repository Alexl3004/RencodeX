import { describe, expect, it } from "vitest";
import { NAV_ALLOWED, NAV_DEFAULTS, restoreNav } from "../app/navModel";

const saved = (o: Record<string, unknown>) => JSON.stringify(o);

describe("navModel — onglet Conteneur fusionné dans Préréglages", () => {
  it("n'autorise plus container, mais garde audio", () => {
    expect(NAV_ALLOWED.encoding).toEqual(["presets", "audio", "subtitles", "tracks", "verify"]);
  });

  it("migre l'ancien onglet « container » vers presets", () => {
    expect(restoreNav(saved({ encoding: "container" })).encoding).toBe("presets");
  });

  it("ne touche pas aux autres clés lors de la migration", () => {
    const out = restoreNav(saved({ encoding: "container", renaming: "format", settings: "ffmpeg" }));
    expect(out.encoding).toBe("presets");
    expect(out.renaming).toBe("format");
    expect(out.settings).toBe("ffmpeg");
  });

  it.each(["presets", "audio", "subtitles", "tracks", "verify"])("conserve l'onglet valide « %s »", (tab) => {
    expect(restoreNav(saved({ encoding: tab })).encoding).toBe(tab);
  });

  it("garde la migration des anciens sous-onglets Pistes", () => {
    const out = restoreNav(saved({ encoding: "defaultAudio" }));
    expect(out.encoding).toBe("tracks");
    expect(out.encodingTracks).toBe("defaultAudio");
  });

  it("valeur inconnue, JSON invalide ou absent : défaut", () => {
    expect(restoreNav(saved({ encoding: "nope" })).encoding).toBe(NAV_DEFAULTS.encoding);
    expect(restoreNav("{oops").encoding).toBe(NAV_DEFAULTS.encoding);
    expect(restoreNav(null).encoding).toBe(NAV_DEFAULTS.encoding);
  });
});
