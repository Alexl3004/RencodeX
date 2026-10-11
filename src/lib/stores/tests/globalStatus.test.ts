import { describe, it, expect } from "vitest";
import { summarizeGlobalStatus } from "../encoding/globalStatus";

const f = (...s: string[]) => s.map((status) => ({ status }));
const base = { encoding: false, paused: false, extracting: false };

describe("summarizeGlobalStatus", () => {
  it("aucun fichier → inactif", () => {
    expect(summarizeGlobalStatus({ ...base, files: [] })).toEqual({ kind: "idle", label: "Inactif" });
  });
  it("encodage : en cours, pourcentage et file d'attente", () => {
    const r = summarizeGlobalStatus({ ...base, encoding: true, percent: 42.7, files: f("encoding", "queued", "queued", "done") });
    expect(r).toEqual({ kind: "encoding", label: "1 en cours · 42 % · 2 en attente" });
  });
  it("encodage lancé mais aucun fichier encore marqué : au moins 1 en cours", () => {
    expect(summarizeGlobalStatus({ ...base, encoding: true, files: f("queued") }).label).toBe("1 en cours · 1 en attente");
  });
  it("pause", () => {
    const r = summarizeGlobalStatus({ ...base, encoding: true, paused: true, files: f("encoding", "queued") });
    expect(r).toEqual({ kind: "paused", label: "En pause · 1 en attente" });
  });
  it("tout terminé, pluriel correct", () => {
    expect(summarizeGlobalStatus({ ...base, files: f("done") }).label).toBe("1 terminé");
    expect(summarizeGlobalStatus({ ...base, files: f("done", "done") }).label).toBe("2 terminés");
  });
  it("prêts + erreurs", () => {
    expect(summarizeGlobalStatus({ ...base, files: f("ready", "ready", "error") })).toEqual({ kind: "ready", label: "2 prêts · 1 erreur" });
  });
  it("que des erreurs → kind error", () => {
    expect(summarizeGlobalStatus({ ...base, files: f("error", "error", "done") })).toEqual({ kind: "error", label: "1 terminé · 2 erreurs" });
  });
  it("extraction de sous-titres", () => {
    expect(summarizeGlobalStatus({ ...base, extracting: true, files: f("ready") }).label).toBe("Extraction des sous-titres");
    const paused = summarizeGlobalStatus({ ...base, extracting: true, paused: true, files: f("ready") });
    expect(paused.kind).toBe("paused");
    expect(paused.label).toBe("Extraction en pause");
  });
});
