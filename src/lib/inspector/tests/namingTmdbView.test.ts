import { describe, it, expect } from "vitest";
import {
  countTmdbTitles, namingSourceView, NOTE_AMBIGUOUS, NOTE_CLOSE, NOTE_DISABLED, NOTE_NO_ANSWER, NOTE_UNREACHABLE,
} from "../namingTmdbView";
import { INSPECTOR_TABS, INSPECTOR_TAB_LABELS, visibleInspectorTabs } from "../inspectorModel";
import type { AppFile, RemoteKindResult } from "#lib/stores/types";

const remote = (over: Partial<RemoteKindResult> = {}): RemoteKindResult => ({
  provider: "tmdb", provider_id: 129, media_type: "movie", title: "Spirited Away", year: 2001,
  is_animation: true, original_language: "ja", origin_country: ["JP"], confidence: "exact",
  from_cache: false, fetched_at: null, stale: false, ...over,
} as RemoteKindResult);

const file = (over: Partial<AppFile> = {}): AppFile => ({ path: "/a.mkv", ...over } as AppFile);

describe("namingSourceView", () => {
  it("namingSourceView", () => {
    // source fichier : titre du fichier, ID affiché si exact
    {
      const v = namingSourceView(file({ remote_kind: remote(), remote_state: "resolved" }), "file", true);
      expect(v).toMatchObject({ state: "file", title: null, idLabel: "#129", note: null });
    }
    // TMDB exacte : titre + année + ID
    {
      const v = namingSourceView(file({ remote_kind: remote(), remote_state: "resolved" }), "tmdb_exact", true);
      expect(v).toMatchObject({ state: "used", title: "Spirited Away (2001)", idLabel: "#129" });
    }
    // explique pourquoi TMDB n'est pas utilisé
    {
      expect(namingSourceView(file(), "tmdb_exact", false).note).toBe(NOTE_DISABLED);
      expect(namingSourceView(file(), "tmdb_exact", true).note).toBe(NOTE_NO_ANSWER);
      expect(namingSourceView(file({ remote_state: "unreachable" }), "tmdb_exact", true).note).toBe(NOTE_UNREACHABLE);
      expect(namingSourceView(file({ remote_kind: remote({ confidence: "ambiguous" }), remote_state: "resolved" }), "tmdb_close", true).note).toBe(NOTE_AMBIGUOUS);
      expect(namingSourceView(file({ remote_kind: remote({ confidence: "close" }), remote_state: "resolved" }), "tmdb_exact", true).note).toBe(NOTE_CLOSE);
    }
    // compte les fichiers dont le titre vient de TMDB
    {
      const files = [
        file({ path: "/1", remote_kind: remote(), remote_state: "resolved" }),
        file({ path: "/2", remote_kind: remote({ confidence: "ambiguous" }), remote_state: "resolved" }),
        file({ path: "/3" }),
      ];
      expect(countTmdbTitles(files, "tmdb_exact", true)).toBe(1);
      expect(countTmdbTitles(files, "file", true)).toBe(0);
      expect(countTmdbTitles(files, "tmdb_exact", false)).toBe(0);
    }
  });
});

describe("onglets de l'inspecteur", () => {
  it("onglets de l'inspecteur", () => {
    // Pistes est en tête, puis Nom de sortie (id apercu) et Détection ; Infos ouvre le groupe Avancé
    {
      expect(INSPECTOR_TABS[0]).toBe("pistes");
      expect(INSPECTOR_TABS[1]).toBe("apercu");
      expect(INSPECTOR_TABS[2]).toBe("detection");
      expect(INSPECTOR_TABS[5]).toBe("infos");
      expect(INSPECTOR_TAB_LABELS.detection).toBe("Détection");
      expect(INSPECTOR_TAB_LABELS.apercu).toBe("Nom de sortie");
      expect(new Set(INSPECTOR_TABS).size).toBe(10);
    }
    // onglets visibles selon le statut des fichiers ciblés
    {
      const st = (...s: string[]) => s.map((status) => ({ status }));
      expect(visibleInspectorTabs([], 0)).toEqual(INSPECTOR_TABS);
      const ready = visibleInspectorTabs(st("ready"), 1);
      expect(ready).not.toContain("verification");
      expect(ready).toContain("detection");
      expect(visibleInspectorTabs(st("encoding"), 1)).not.toContain("verification");
      expect(visibleInspectorTabs(st("done"), 1)).toContain("verification");
      expect(visibleInspectorTabs(st("error"), 1)).not.toContain("verification");
      const analysing = visibleInspectorTabs(st("analysing"), 1);
      expect(analysing).not.toContain("detection");
      expect(analysing).toContain("pistes");
      // multi : un seul fichier terminé suffit
      expect(visibleInspectorTabs(st("ready", "done"), 2)).toContain("verification");
    }
  });
});
