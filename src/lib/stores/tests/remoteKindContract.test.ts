import { describe, it, expect } from "vitest";
import contract from "../../../../shared/remote_kind_contract.json";
import {
  DETECTION_SOURCES, LOOKUP_STATES, REMOTE_CONFIDENCES, REMOTE_MEDIA_TYPES, REMOTE_KIND_KEYS,
  isRemoteKindResult, isKindLookup,
} from "../files/remoteKind";

/**
 * Contrat Rust ↔ TS du verdict de la base de métadonnées : `shared/remote_kind_contract.json`
 * est aussi lu par `src-tauri/tests/tests_remote_kind_contract.rs` (désérialisation stricte en
 * `RemoteKindResult` + ré-sérialisation identique). Ici : les listes de valeurs et la garde de
 * type du front doivent correspondre exactement à la fixture.
 */

const results = contract.results as Record<string, unknown>;
const lookups = contract.lookups as Record<string, unknown>;

describe("contrat remote_kind — valeurs", () => {
  it("contrat remote_kind — valeurs", () => {
    // listes de valeurs identiques à la fixture
    {
      expect([...DETECTION_SOURCES]).toEqual(contract.detection_sources);
      expect([...LOOKUP_STATES]).toEqual(contract.lookup_states);
      expect([...REMOTE_CONFIDENCES]).toEqual(contract.confidences);
      expect([...REMOTE_MEDIA_TYPES]).toEqual(contract.media_types);
    }
    // un exemple par confiance + stale
    {
      expect(Object.keys(results).sort()).toEqual([...REMOTE_CONFIDENCES, "stale"].sort());
      for (const c of REMOTE_CONFIDENCES) {
        expect((results[c] as { confidence: string }).confidence).toBe(c);
      }
      const stale = results.stale as { stale: boolean; from_cache: boolean };
      expect(stale.stale).toBe(true);
      expect(stale.from_cache).toBe(true);
    }
    // un exemple par état de recherche (dont unreachable)
    {
      expect(Object.keys(lookups).sort()).toEqual([...LOOKUP_STATES].sort());
      for (const st of LOOKUP_STATES) expect((lookups[st] as { state: string }).state).toBe(st);
    }
  });
});

describe("contrat remote_kind — forme", () => {
  it("contrat remote_kind — forme", () => {
    for (const name of Object.keys(results)) {
      const r = results[name] as Record<string, unknown>;
      expect(Object.keys(r).sort()).toEqual([...REMOTE_KIND_KEYS].sort());
      expect(isRemoteKindResult(r)).toBe(true);
    }
    for (const name of Object.keys(lookups)) {
      expect(isKindLookup(lookups[name])).toBe(true);
    }
    // seul « resolved » porte un verdict
    {
      for (const st of LOOKUP_STATES) {
        const l = lookups[st] as { remote: unknown };
        expect(l.remote === null).toBe(st !== "resolved");
      }
    }
  });
});

describe("isRemoteKindResult — rejette ce qui dérive du contrat", () => {
  const exact = () => structuredClone(results.exact) as Record<string, unknown>;

  it("isRemoteKindResult — rejette ce qui dérive du contrat", () => {
    // clé manquante, clé en trop, mauvais type, valeur hors énumération
    {
      const missing = exact(); delete missing.stale;
      expect(isRemoteKindResult(missing)).toBe(false);
      expect(isRemoteKindResult({ ...exact(), extra: 1 })).toBe(false);
      expect(isRemoteKindResult({ ...exact(), year: "2001" })).toBe(false);
      expect(isRemoteKindResult({ ...exact(), confidence: "certain" })).toBe(false);
      expect(isRemoteKindResult({ ...exact(), media_type: "show" })).toBe(false);
      expect(isRemoteKindResult({ ...exact(), origin_country: "JP" })).toBe(false);
    }
    // null accepté uniquement là où le contrat le prévoit
    {
      expect(isRemoteKindResult({ ...exact(), year: null, provider_id: null, original_language: null, fetched_at: null, media_type: null })).toBe(true);
      expect(isRemoteKindResult({ ...exact(), title: null })).toBe(false);
      expect(isRemoteKindResult({ ...exact(), is_animation: null })).toBe(false);
      expect(isRemoteKindResult(null)).toBe(false);
      expect(isRemoteKindResult([])).toBe(false);
    }
    // KindLookup : état inconnu ou verdict invalide rejetés
    {
      expect(isKindLookup({ state: "waiting", remote: null })).toBe(false);
      expect(isKindLookup({ state: "resolved", remote: { title: "x" } })).toBe(false);
      expect(isKindLookup({ state: "pending" })).toBe(false);
    }
  });
});
