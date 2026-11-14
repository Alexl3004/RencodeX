import { describe, expect, it } from "vitest";
import { buildFfmpegMenu, shortFfmpegVersion, type FfmpegMenuInput } from "../app/ffmpegMenuModel";

const base: FfmpegMenuInput = { detection: null, update: null, updateChecking: false, updateError: null, busy: false };

describe("shortFfmpegVersion", () => {
  it("garde le numéro de version seul", () => {
    expect(shortFfmpegVersion("7.1-full_build-www.gyan.dev")).toBe("7.1");
    expect(shortFfmpegVersion("n6.1.2")).toBe("6.1.2");
    expect(shortFfmpegVersion("N-112233-gabc")).toBe("N-112233-gabc");
  });
});

describe("buildFfmpegMenu", () => {
  it("buildFfmpegMenu", () => {
    // état inconnu : pas de valeur à droite, pas de ligne de mise à jour
    {
      const m = buildFfmpegMenu(base);
      expect(m.value).toBeUndefined();
      expect(m.statusLine).toBe("État de FFmpeg inconnu");
      expect(m.updateLine).toBeNull();
    }
    // prêt : version courte à droite et dans la ligne d'état
    {
      const m = buildFfmpegMenu({ ...base, detection: { ready: true, version: "7.1-full_build" } });
      expect(m.value).toBe("7.1");
      expect(m.statusLine).toBe("FFmpeg 7.1 · prêt");
    }
    // introuvable
    {
      const m = buildFfmpegMenu({ ...base, detection: { ready: false, version: null } });
      expect(m.value).toBe("Introuvable");
    }
    // résultat de la recherche de mise à jour
    {
      expect(buildFfmpegMenu({ ...base, updateChecking: true }).updateLine).toBe("Recherche en cours…");
      expect(buildFfmpegMenu({ ...base, updateChecking: true }).checkUpdate.disabled).toBe(true);
      expect(buildFfmpegMenu({ ...base, updateError: "x" }).updateLine).toBe("Vérification impossible");
      expect(buildFfmpegMenu({ ...base, update: { status: "up_to_date", latestVersion: "7.1" } }).updateLine).toBe("FFmpeg est à jour");
      expect(buildFfmpegMenu({ ...base, update: { status: "update_available", latestVersion: "7.2" } }).updateLine).toBe("Mise à jour disponible : 7.2 (FFmpeg…)");
    }
    // installation en cours : les actions attendent
    {
      const m = buildFfmpegMenu({ ...base, busy: true });
      expect(m.refresh.disabled).toBe(true);
      expect(m.checkUpdate.disabled).toBe(true);
    }
  });
});
