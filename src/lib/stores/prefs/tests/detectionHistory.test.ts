import { describe, it, expect } from "vitest";
import {
  HISTORY_MAX, describeLookup, errorEntry, formatTitle, pushEntries, summarizeHistory,
  type HistoryEntry, type NewHistoryEntry,
} from "../detectionHistory";
import type { RemoteKindResult } from "../../types";

const remote = (o: Partial<RemoteKindResult> = {}): RemoteKindResult => ({
  provider: "tmdb", provider_id: 1, media_type: "tv", title: "Bluey", year: 2018, is_animation: true, original_language: "en",
  origin_country: ["AU"], confidence: "exact", from_cache: false, fetched_at: "2026-10-25T09:30:00Z", stale: false, ...o,
});
const entry = (id: number, o: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id, at: id, command: "lookup", title: `T${id}`, year: null, outcome: "found", origin: "network", confidence: "exact", matched: null, message: null, files: 1, ...o,
});

describe("describeLookup", () => {
  it("describeLookup", () => {
    // verdict exact : trouvé, origine TMDB / cache / périmé, œuvre reconnue
    {
      expect(describeLookup({ state: "resolved", remote: remote() })).toMatchObject({ outcome: "found", origin: "network", matched: "Bluey (2018)" });
      expect(describeLookup({ state: "resolved", remote: remote({ from_cache: true }) })?.origin).toBe("cache");
      expect(describeLookup({ state: "resolved", remote: remote({ from_cache: true, stale: true }) })?.origin).toBe("stale");
    }
    // proche / ambigu / aucun : issues distinctes, œuvre seulement si exact ou proche
    {
      expect(describeLookup({ state: "resolved", remote: remote({ confidence: "close" }) })).toMatchObject({ outcome: "close", matched: "Bluey (2018)" });
      expect(describeLookup({ state: "resolved", remote: remote({ confidence: "ambiguous" }) })).toMatchObject({ outcome: "ambiguous", matched: null });
      expect(describeLookup({ state: "resolved", remote: remote({ confidence: "none", title: "" }) })).toMatchObject({ outcome: "notfound", matched: null });
    }
    // injoignable : sans origine ; désactivé / en attente : rien à journaliser
    {
      expect(describeLookup({ state: "unreachable", remote: null })).toMatchObject({ outcome: "unreachable", origin: null });
      expect(describeLookup({ state: "disabled", remote: null })).toBeNull();
      expect(describeLookup({ state: "pending", remote: null })).toBeNull();
    }
  });
});

describe("pushEntries", () => {
  it("pushEntries", () => {
    // le plus récent d'abord, l'ordre d'un même lot est conservé, plafonné
    {
      const list = pushEntries([entry(1)], [entry(2), entry(3)]);
      expect(list.map((e) => e.id)).toEqual([3, 2, 1]);
      const many = pushEntries([], Array.from({ length: HISTORY_MAX + 20 }, (_, i) => entry(i)));
      expect(many).toHaveLength(HISTORY_MAX);
    }
    // ne modifie pas la liste reçue
    {
      const base = [entry(1)];
      pushEntries(base, [entry(2)]);
      expect(base).toHaveLength(1);
    }
  });
});

describe("textes", () => {
  it("textes", () => {
    // titre avec année ; erreur sans résultat
    {
      expect(formatTitle({ title: "Bluey", year: 2018 })).toBe("Bluey · 2018");
      expect(formatTitle({ title: "Bluey", year: null })).toBe("Bluey");
      const e: NewHistoryEntry = errorEntry({ command: "refresh", title: "X", year: null, files: 2 }, "clé refusée");
      expect(e).toMatchObject({ outcome: "error", origin: null, message: "clé refusée", command: "refresh" });
    }
    // résumé
    {
      expect(summarizeHistory([])).toBe("Aucune requête dans cette session");
      expect(summarizeHistory([entry(1), entry(2, { outcome: "unreachable" }), entry(3, { outcome: "error" }), entry(4, { outcome: "notfound" })]))
        .toBe("4 requêtes · 1 trouvée · 1 sans correspondance · 1 injoignable · 1 erreur");
    }
  });
});
