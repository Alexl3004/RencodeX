import { describe, it, expect } from "vitest";
import {
  DISABLED_TEXT, EMPTY_TEXT, IDLE_TEXT, INCOMPLETE_TEXT, QUOTA_NOTE, SEARCHING_TEXT, searchLabel, subtitlesView,
  type SubtitlesViewInput,
} from "../subtitlesViewModel";

const input = (o: Partial<SubtitlesViewInput> = {}): SubtitlesViewInput => ({
  enabled: true, configured: true, status: "idle", quotaExhausted: false, shown: 0, total: 0, error: null, resetIn: null, targetCount: 1, ...o,
});

describe("subtitlesView", () => {
  it("subtitlesView", () => {
    // idle : message + bouton « Rechercher »
    {
      const v = subtitlesView(input());
      expect(v.kind).toBe("idle");
      expect(v.title).toBe(IDLE_TEXT);
      expect(v.search).toEqual({ label: "Rechercher des sous-titres", disabled: false });
      expect(v.showResults).toBe(false);
    }
    // searching : loader + Annuler, pas de bouton de recherche
    {
      const v = subtitlesView(input({ status: "searching" }));
      expect(v).toMatchObject({ kind: "searching", title: SEARCHING_TEXT, loader: true, cancel: true, search: null });
    }
    // done sans résultat : « Aucun résultat »
    {
      const v = subtitlesView(input({ status: "done" }));
      expect(v).toMatchObject({ kind: "empty", title: EMPTY_TEXT, showResults: false });
      expect(v.search).not.toBeNull();
    }
    // done avec N résultats : liste et filtres
    {
      const v = subtitlesView(input({ status: "done", shown: 3, total: 3 }));
      expect(v).toMatchObject({ kind: "results", showResults: true, showFilters: true, downloadsDisabled: false });
    }
    // done : les filtres masquent tout → message dédié, filtres conservés pour les défaire
    {
      const v = subtitlesView(input({ status: "done", shown: 0, total: 4 }));
      expect(v).toMatchObject({ kind: "empty", showResults: false, showFilters: true });
      expect(v.title).toContain("filtres");
    }
    // error : message + « Réessayer »
    {
      const v = subtitlesView(input({ status: "error", error: "OpenSubtitles est injoignable." }));
      expect(v).toMatchObject({ kind: "error", title: "OpenSubtitles est injoignable.", search: { label: "Réessayer", disabled: false } });
    }
    // quota_exhausted : message avec heure + téléchargements désactivés, résultats déjà reçus gardés
    {
      const v = subtitlesView(input({ status: "quota_exhausted", resetIn: "dans 3 h", shown: 2, total: 2 }));
      expect(v.kind).toBe("quota_exhausted");
      expect(v.title).toBe("Quota épuisé. Réinitialisation : dans 3 h.");
      expect(v.downloadsDisabled).toBe(true);
      expect(v.showResults).toBe(true);
    }
    // quota épuisé connu hors recherche : téléchargements désactivés
    {
      expect(subtitlesView(input({ status: "done", shown: 1, total: 1, quotaExhausted: true })).downloadsDisabled).toBe(true);
    }
    // disabled (réglage coupé) : message + lien vers Paramètres, rien d'autre
    {
      const v = subtitlesView(input({ enabled: false, status: "done", shown: 5, total: 5 }));
      expect(v).toMatchObject({ kind: "disabled", title: DISABLED_TEXT, settingsLink: true, search: null, showResults: false, downloadsDisabled: true });
    }
    // activé mais sans identifiants : configuration incomplète + lien
    {
      expect(subtitlesView(input({ configured: false }))).toMatchObject({ kind: "disabled", title: INCOMPLETE_TEXT, settingsLink: true });
    }
    // libellé multi-fichiers et avertissement de quota
    {
      expect(searchLabel(3)).toBe("Rechercher des sous-titres (3)");
      expect(subtitlesView(input({ targetCount: 3 })).search?.label).toBe("Rechercher des sous-titres (3)");
      expect(QUOTA_NOTE).toContain("1 unité de quota");
    }
  });
});
