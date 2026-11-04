import { describe, it, expect } from "vitest";
import { encodeBlockReason, type EncodeGateInput } from "../encodeGate";

const base: EncodeGateInput = { encoding: false, analysing: false, fileCount: 3, readyCount: 3, allDone: false };

describe("encodeBlockReason", () => {
  it("lot prêt : aucune raison", () => {
    expect(encodeBlockReason(base)).toBeNull();
  });
  it("encodage en cours prime sur le reste", () => {
    expect(encodeBlockReason({ ...base, encoding: true, analysing: true })).toBe("Encodage en cours");
  });
  it("analyse en cours", () => {
    expect(encodeBlockReason({ ...base, analysing: true, readyCount: 0 })).toBe("Analyse des fichiers en cours…");
  });
  it("liste vide", () => {
    expect(encodeBlockReason({ ...base, fileCount: 0, readyCount: 0 })).toMatch(/^Aucun fichier :/);
  });
  it("tout est déjà encodé", () => {
    expect(encodeBlockReason({ ...base, readyCount: 0, allDone: true })).toBe("Tous les fichiers sont déjà encodés");
  });
  it("rien de prêt (échecs, ignorés…)", () => {
    expect(encodeBlockReason({ ...base, readyCount: 0 })).toBe("Aucun fichier prêt à encoder");
  });
});
