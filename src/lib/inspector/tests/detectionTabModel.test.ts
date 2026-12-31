import { describe, expect, it } from "vitest";
import type { AppFile } from "#lib/stores/types";
import { episodeText, kindReason, workOrigin, workRows, worksHead } from "../detectionTabModel";

const file = (name: string, title: string, remote?: { id: number | null; title: string; confidence: string }, over = {}) => ({
  path: `C:\\V\\${name}`, filename: name, status: "ready", streams: [], audio_langs: [], sub_langs: [], cleaned: { title, year: "", season_episode: "" },
  remote_kind: remote ? { provider_id: remote.id, media_type: "movie", title: remote.title, confidence: remote.confidence, year: 2020, origin_countries: [], origin_country: [], genres: [], genre_ids: [], is_animation: false } : null,
  ...over,
}) as unknown as AppFile;
const deps = { active: true, isValidated: (f: AppFile) => f.filename.startsWith("soul"), isPending: () => false, isEditable: (f: AppFile) => !f.filename.startsWith("fini") };

describe("onglet Détection", () => {
  it("dit d'où vient l'œuvre", () => {
    const f = file("a.mkv", "A", { id: 1, title: "A", confidence: "exact" });
    expect(workOrigin(f, false)).toBe("Trouvée automatiquement, correspondance exacte");
    expect(workOrigin(f, true)).toBe("Validée par vous");
  });
  it("écrit l'épisode en toutes lettres", () => {
    expect(episodeText("S01E03")).toBe("Saison 1, épisode 3");
    expect(episodeText("S02E01-E02")).toBe("Saison 2, épisodes 1 à 2");
    expect(episodeText("E12")).toBe("Épisode 12");
    expect(episodeText("Spécial 2")).toBe("Spécial 2");
    expect(episodeText("")).toBe("");
  });
  it("explique le type en une phrase", () => {
    expect(kindReason({ source: "override", reasons: [] })).toBe("Choisi à la main.");
    expect(kindReason({ source: "heuristic", reasons: ["heuristique animé : +2 piste japonaise", "heuristique animé : -1 épisode long (série live)"] }))
      .toBe("Estimé d'après le fichier : une piste audio japonaise.");
    expect(kindReason({ source: "remote", reasons: [] })).toBe("D'après la fiche TMDB.");
  });
  it("regroupe par œuvre, celles à vérifier d'abord", () => {
    const rows = workRows([
      file("soul.mkv", "Soul", { id: 2, title: "Soul", confidence: "close" }),
      file("a1.mkv", "A", { id: 1, title: "A", confidence: "exact" }),
      file("a2.mkv", "A bis", { id: 1, title: "A", confidence: "exact" }),
      file("b.mkv", "Bluey", { id: null, title: "", confidence: "none" }),
      file("c.mkv", "C", { id: 3, title: "Cé", confidence: "close" }),
      file("fini.mkv", "Fargo", { id: null, title: "", confidence: "none" }),
    ], deps);
    expect(rows.map((r) => [r.title, r.count, r.state])).toEqual([
      ["Bluey", "1 fichier", "Non reconnue, à choisir"],
      ["Cé", "1 fichier", "Correspondance approchante, à vérifier"],
      ["Soul", "1 fichier", "Validée par vous"],
      ["A", "2 fichiers", "Trouvée automatiquement"],
      ["Fargo", "1 fichier", "Non reconnue"],
    ]);
    expect(worksHead(rows, 5)).toEqual({ title: "5 œuvres", note: "", alert: "2 œuvres à vérifier" });
    expect(worksHead(rows.slice(3, 4), 2)).toEqual({ title: "Une seule œuvre pour les 2 fichiers", note: "Rien à vérifier", alert: null });
  });
});
