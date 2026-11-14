import { describe, it, expect } from "vitest";
import { detectionMarker } from "../rowSignals";
import { resolveDetection } from "../../stores/files/resolveDetection";
import type { KindInput } from "../../stores/files/mediaKind";
import type { RemoteKindResult } from "../../stores/types";

const MIN = 60;
const remote = (o: Partial<RemoteKindResult> = {}): RemoteKindResult => ({
  provider: "tmdb", provider_id: 1, media_type: "movie", title: "Chihiro", year: 2001, is_animation: true,
  original_language: "ja", origin_country: ["JP"], confidence: "exact", from_cache: false,
  fetched_at: "2026-10-25T09:30:00Z", stale: false, ...o,
});
const chihiro = (extra: Partial<KindInput> = {}): KindInput => ({
  audio_langs: ["fre"], filename: "Le.Voyage.de.Chihiro.2001.MULTi.1080p.mkv", path: "C:\\Films\\Chihiro.mkv",
  duration_secs: 125 * MIN, cleaned: { title: "Le Voyage de Chihiro", season_episode: "", year: "2001" }, ...extra,
});

describe("detectionMarker (lecture seule de resolveDetection(file).source)", () => {
  it("detectionMarker (lecture seule de resolveDetection(file).source)", () => {
    // heuristique : aucun marqueur (état normal)
    {
      expect(resolveDetection(chihiro()).source).toBe("heuristic");
      expect(detectionMarker(chihiro())).toBeNull();
      expect(detectionMarker(chihiro({ remote_state: "pending" }))).toBeNull();
      expect(detectionMarker(chihiro({ remote_state: "disabled" }))).toBeNull();
    }
    // base (verdict exact) : ✓ avec nom accessible
    {
      const f = chihiro({ remote_kind: remote(), remote_state: "resolved" });
      expect(resolveDetection(f).source).toBe("remote");
      expect(detectionMarker(f)).toEqual({ icon: "confirmed", glyph: "✓", label: "Type confirmé par la base TMDB" });
    }
    // correction manuelle : ✎, même avec un verdict de la base
    {
      const f = chihiro({ content_kind_override: "movie", remote_kind: remote(), remote_state: "resolved" });
      expect(detectionMarker(f)?.glyph).toBe("✎");
      expect(detectionMarker(f)?.icon).toBe("edited");
      expect(detectionMarker(f)?.label).toBe("Type corrigé manuellement");
    }
    // base injoignable : ? (non vérifié), l'heuristique reste le résultat
    {
      const f = chihiro({ remote_state: "unreachable" });
      expect(resolveDetection(f).source).toBe("heuristic");
      expect(detectionMarker(f)?.glyph).toBe("?");
      expect(detectionMarker(f)?.icon).toBe("unverified");
      expect(detectionMarker(f)?.label).toMatch(/Non vérifié/);
    }
    // correction manuelle prioritaire sur « injoignable »
    {
      expect(detectionMarker(chihiro({ content_kind_override: "movie", remote_state: "unreachable" }))?.glyph).toBe("✎");
    }
    // verdict ignoré (ambigu / aucun) : pas de marqueur ✓
    {
      expect(detectionMarker(chihiro({ remote_kind: remote({ confidence: "ambiguous" }), remote_state: "resolved" }))).toBeNull();
    }
    // chaque glyphe a un libellé non vide (aria-label obligatoire)
    {
      const all = [
        detectionMarker(chihiro({ remote_kind: remote(), remote_state: "resolved" })),
        detectionMarker(chihiro({ content_kind_override: "movie" })),
        detectionMarker(chihiro({ remote_state: "unreachable" })),
      ];
      for (const m of all) expect(m?.label.length ?? 0).toBeGreaterThan(10);
    }
  });
});
