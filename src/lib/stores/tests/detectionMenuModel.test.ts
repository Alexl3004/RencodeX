import { describe, it, expect } from "vitest";
import { buildDetectionMenu, detectionValue, type DetectionMenuInput } from "../app/detectionMenuModel";

const base = (o: Partial<DetectionMenuInput> = {}): DetectionMenuInput => ({
  config: { enabled: true, tmdb_api_key: "abc" }, loaded: true, saving: false, testing: false, clearing: false,
  testResult: null, stats: { entries: 12, size_bytes: 4096 } as any, history: [], fileCount: 3, keyDraft: "", ...o,
});

describe("detectionValue", () => {
  it("Activée / Sans clé / Désactivée", () => {
    expect(detectionValue({ enabled: true, tmdb_api_key: "k" })).toBe("Activée");
    expect(detectionValue({ enabled: true, tmdb_api_key: "  " })).toBe("Sans clé");
    expect(detectionValue({ enabled: false, tmdb_api_key: "k" })).toBe("Désactivée");
  });
});

describe("buildDetectionMenu", () => {
  it("buildDetectionMenu", () => {
    // case d'activation : état courant, inactive tant que la config n'est pas lue ou pendant une écriture
    {
      expect(buildDetectionMenu(base()).toggle).toMatchObject({ checked: true, disabled: false });
      expect(buildDetectionMenu(base({ loaded: false })).toggle.disabled).toBe(true);
      expect(buildDetectionMenu(base({ saving: true })).toggle.disabled).toBe(true);
      expect(buildDetectionMenu(base({ config: { enabled: false, tmdb_api_key: "" } })).toggle.checked).toBe(false);
    }
    // case cache : activée par défaut, reflète le réglage, inactive pendant une écriture
    {
      expect(buildDetectionMenu(base()).cacheToggle).toMatchObject({ checked: true, disabled: false });
      expect(buildDetectionMenu(base({ config: { enabled: false, tmdb_api_key: "", use_cache_when_disabled: false } })).cacheToggle.checked).toBe(false);
      expect(buildDetectionMenu(base({ saving: true })).cacheToggle.disabled).toBe(true);
      expect(buildDetectionMenu(base({ loaded: false })).cacheToggle.disabled).toBe(true);
    }
    // clé : libellé Saisir / Modifier, Supprimer seulement avec une clé, jamais la clé elle-même
    {
      const withKey = buildDetectionMenu(base());
      expect(withKey.keyEdit.label).toBe("Modifier la clé…");
      expect(withKey.removeKey.disabled).toBe(false);
      expect(JSON.stringify(withKey)).not.toContain("abc");
      const noKey = buildDetectionMenu(base({ config: { enabled: true, tmdb_api_key: "" } }));
      expect(noKey.keyEdit.label).toBe("Saisir la clé…");
      expect(noKey.removeKey.disabled).toBe(true);
      expect(noKey.keyLine).toBe("Clé API : aucune");
    }
    // test : possible avec une clé enregistrée ou saisie, pas pendant un test ; résultat avec ton
    {
      expect(buildDetectionMenu(base({ config: { enabled: true, tmdb_api_key: "" } })).test.disabled).toBe(true);
      expect(buildDetectionMenu(base({ config: { enabled: true, tmdb_api_key: "" }, keyDraft: "nouvelle" })).test.disabled).toBe(false);
      const t = buildDetectionMenu(base({ testing: true }));
      expect(t.test).toMatchObject({ label: "Test en cours…", disabled: true });
      expect(buildDetectionMenu(base({ testResult: { ok: false, message: "Clé refusée" } })).testResult).toEqual({ text: "Clé refusée", tone: "danger" });
    }
    // cache : résumé, « Vider » inactif quand vide ou en cours
    {
      expect(buildDetectionMenu(base()).cacheLine).toContain("12");
      expect(buildDetectionMenu(base()).clearCache.disabled).toBe(false);
      expect(buildDetectionMenu(base({ stats: { entries: 0, size_bytes: 0 } as any })).clearCache.disabled).toBe(true);
      expect(buildDetectionMenu(base({ clearing: true })).clearCache.label).toBe("Vidage en cours…");
      expect(buildDetectionMenu(base({ stats: null })).cacheLine).toBe("Cache : lecture…");
    }
    // historique et rapport : inactifs sans contenu
    {
      const m = buildDetectionMenu(base({ fileCount: 0 }));
      expect(m.historyLine).toBe("Aucune requête dans cette session");
      expect(m.clearHistory.disabled).toBe(true);
      expect(m.report.disabled).toBe(true);
      expect(buildDetectionMenu(base()).report.disabled).toBe(false);
      expect(m.openLabel).toBe("Ouvrir Détection…");
      expect(m.keyAnchor).toBe("Clé API TMDB");
    }
  });
});
