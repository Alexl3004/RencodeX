import { describe, it, expect } from "vitest";
import contract from "../../../../shared/opensubtitles_result_contract.json";

/**
 * Contrat Rust → TS d'un résultat de recherche OpenSubtitles : `shared/opensubtitles_result_contract.json`
 * est aussi lu par `src-tauri/tests/tests_opensubtitles_contract.rs`.
 *
 *   - Rust vérifie que chaque exemple se désérialise en `SearchResult` (champs inconnus refusés)
 *     et se re-sérialise à l'identique ;
 *   - ici on vérifie la forme de la fixture et qu'un validateur strict rejette les champs inconnus,
 *     en attendant le modèle TS (phase UI).
 *
 * Si ce test échoue après l'ajout d'un champ : mettre à jour la fixture ET `SearchResult` côté Rust.
 */

type Json = Record<string, unknown>;
const fields = contract.fields as Record<string, string>;
const examples = Object.entries(contract.results as Record<string, Json>);

const kind = (v: unknown) => (v === null ? "null" : typeof v);

/** Vrai si `o` a exactement les clés de `fields` avec des types autorisés. */
function isSearchResult(o: Json): boolean {
  const keys = Object.keys(o).sort();
  if (JSON.stringify(keys) !== JSON.stringify(Object.keys(fields).sort())) return false;
  return keys.every((k) => fields[k].split("|").includes(kind(o[k])));
}

describe("opensubtitles_result_contract.json", () => {
  it("décrit les 29 champs attendus", () => {
    expect(Object.keys(fields)).toHaveLength(29);
    expect(Object.keys(fields)).toContain("file_id");
    expect(Object.keys(fields)).toContain("subtitle_id");
  });

  it.each(examples)("l'exemple %s respecte exactement la table `fields`", (_name, ex) => {
    expect(isSearchResult(ex)).toBe(true);
  });

  it.each(examples)("l'exemple %s survit à un aller-retour JSON", (_name, ex) => {
    expect(JSON.parse(JSON.stringify(ex))).toEqual(ex);
  });

  it("rejette un champ inconnu, un champ manquant et un mauvais type", () => {
    const base = { ...examples[0][1] };
    expect(isSearchResult({ ...base, inconnu: 1 })).toBe(false);
    const { file_id: _omit, ...sans } = base;
    expect(isSearchResult(sans)).toBe(false);
    expect(isSearchResult({ ...base, file_id: "11047023" })).toBe(false);
    expect(isSearchResult({ ...base, file_id: null })).toBe(false);
  });

  it("ne confond jamais file_id et subtitle_id", () => {
    for (const [, ex] of examples) expect(String(ex.file_id)).not.toBe(ex.subtitle_id);
  });
});
