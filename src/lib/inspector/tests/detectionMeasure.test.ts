import { describe, it, expect } from "vitest";
import { PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
import { applyKindLookup, buildLookupPlan } from "#lib/stores/files/remoteLookup";
import type { AppFile, KindLookup, RemoteKindResult } from "#lib/stores/types";
import { reportCounts, reportMarkdown, reportRows } from "../detectionReport";
import template from "../../../../docs/dev/mesure-detection.md?raw";
import { SCORE_LABELS, formatScore, parseRows, scoreMarkdown, scoreRows } from "../detectionScore";

const MIN = 60;
const remote = (o: Partial<RemoteKindResult> = {}): RemoteKindResult => ({
  provider: "tmdb", provider_id: 1, media_type: "movie", title: "X", year: 2000, is_animation: true,
  original_language: "en", origin_country: ["US"], confidence: "exact", from_cache: false,
  fetched_at: "2026-10-25T09:30:00Z", stale: false, ...o,
});
const file = (path: string, title: string, o: Partial<AppFile> = {}): AppFile => ({
  path, filename: path.split("\\").pop()!, size_mb: 1, duration_secs: 100 * MIN, fps: 24, audio_langs: ["fre"], sub_langs: [],
  streams: [], status: "ready", output_name: "n", output_ext: ".mkv", sub_extract_status: "none", external_subs: [],
  cleaned: { title, season_episode: "", year: "" } as any, ...o,
} as AppFile);
const deps = { autoPresetFor: (() => null) as any, nameFor: (f: AppFile) => f.output_name };

describe("scoreLabels", () => {
  it("restent identiques aux libellés de l'application", () => {
    expect([...SCORE_LABELS].sort()).toEqual(Object.values(PROFILE_LABELS).sort());
  });
});

describe("rapport de mesure ↔ score", () => {
  // Faux serveur : un verdict par titre ; « Drama » = live japonais, « Perdu » = aucune correspondance.
  const server: Record<string, KindLookup> = {
    "Le Roi Lion": { state: "resolved", remote: remote({ title: "Le Roi Lion", year: 1994 }) },
    "Chihiro": { state: "resolved", remote: remote({ title: "Chihiro", original_language: "ja", origin_country: ["JP"] }) },
    "Drama": { state: "resolved", remote: remote({ title: "Drama", is_animation: false, original_language: "ja", origin_country: ["JP"] }) },
    "Flou": { state: "resolved", remote: remote({ confidence: "ambiguous" }) },
    "Perdu": { state: "resolved", remote: remote({ confidence: "none", provider_id: null, media_type: null, title: "", is_animation: false, original_language: null, origin_country: [] }) },
  };

  /** Lot de 40 fichiers sur 5 titres distincts (8 chacun). */
  const batch = (): AppFile[] => {
    const titles = Object.keys(server);
    return Array.from({ length: 40 }, (_, i) => file(`C:\\v\\${titles[i % 5]}.${i}.mkv`, titles[i % 5]));
  };
  /** Rejoue ce que fait le moteur Rust : un événement par titre distinct, tous ses fichiers dedans. */
  const runPlan = (files: AppFile[]): { files: AppFile[]; requests: number } => {
    const plan = buildLookupPlan(files);
    let cur = files;
    for (const q of plan.queries) {
      const lk = server[q.title] ?? { state: "unreachable", remote: null };
      cur = applyKindLookup(cur, new Set(plan.groups.get(q.path)), lk as KindLookup, deps).files;
    }
    return { files: cur, requests: plan.queries.length };
  };

  it("rapport de mesure ↔ score", () => {
    // 40 fichiers sur 5 titres : 5 requêtes, 0 au second passage
    {
      const first = runPlan(batch());
      expect(first.requests).toBe(5);
      const second = runPlan(first.files);
      expect(second.requests).toBe(0);
    }
    // le comptage du rapport reflète les verdicts rangés
    {
      const { files } = runPlan(batch());
      expect(reportCounts(files, true)).toMatchObject({ files: 40, exact: 24, ambiguous: 8, none: 8, unreachable: 0 });
      expect(reportCounts(files, true).remote).toBe(24);
    }
    // un fichier injoignable apparaît « Injoignable » et compte comme tel dans le score
    {
      const f = file("C:\\v\\Autre.mkv", "Autre");
      const { files } = runPlan([f]);
      expect(reportRows(files, true)[0].confidence).toBe("Injoignable");
      const md = reportMarkdown(files, true).replace("|  | Film |", "| Film | Film |");
      expect(scoreMarkdown(`## Jeu de test\n\n${md}`).unreachable).toBe(1);
    }
    // détection désactivée : confiance « — » et aucun faux compteur
    {
      const { files } = runPlan(batch());
      expect(reportRows(files, false)[0].confidence).toBe("—");
      expect(reportCounts(files, false)).toMatchObject({ exact: 0, ambiguous: 0, unreachable: 0 });
    }
    // le tableau exporté se relit et se note de bout en bout
    {
      const { files } = runPlan(batch().slice(0, 5));
      const md = `## Jeu de test\n\n${reportMarkdown(files, true)}\n\n## Notes\n`;
      const rows = parseRows(md);
      expect(rows).toHaveLength(5);
      // L'utilisateur renseigne le type attendu ; la colonne « Correct ? » est déduite.
      const expected: Record<string, string> = {
        "Le Roi Lion": "Film d'animation", Chihiro: "Film d'animation", Drama: "Film", Flou: "Film", Perdu: "Film",
      };
      const filled = rows.map((r) => ({ ...r, expected: expected[r.file.split(".")[0]] }));
      const s = scoreRows(filled);
      expect(s.total).toBe(5);
      expect(s.ambiguous).toBe(1);
      expect(s.correct).toBe(s.total - filled.filter((r) => r.obtained !== r.expected).length);
      expect(formatScore(s)).toContain("## Score global");
    }
    // le nom du fichier est exporté, jamais le chemin ; `|` échappé
    {
      const f = file("C:\\Privé\\Dossier secret\\A|B.mkv", "A B");
      const md = reportMarkdown([f], true);
      expect(md).not.toContain("Dossier secret");
      expect(md).toContain("A\\|B.mkv");
      expect(parseRows(`## Jeu de test\n${md}`)[0].file).toBe("A|B.mkv");
    }
  });
});

describe("scoreRows", () => {
  const row = (expected: string, obtained: string, confidence = "Exacte", correct = "") =>
    ({ file: "f", expected, obtained, source: "Base TMDB", confidence, correct });

  it("scoreRows", () => {
    // compte faux positifs / négatifs Animé et Animation séparément
    {
      const s = scoreRows([
        row("Film", "Animé"),                         // faux positif Animé
        row("Animé", "Film d'animation"),             // faux négatif Animé + faux positif Animation
        row("Série d'animation", "Série"),            // faux négatif Animation
        row("Film d'animation", "Film d'animation"),  // correct
        row("Série", "Série"),                        // correct
      ]);
      expect(s).toMatchObject({
        total: 5, correct: 2, ratePct: 40, falsePositiveAnime: 1, falseNegativeAnime: 1,
        falsePositiveAnimation: 1, falseNegativeAnimation: 1, decision: "needed",
      });
      expect(s.animeFamilyTotal).toBe(3);
      expect(s.animeFamilyWrongPct).toBeCloseTo(66.7, 1);
    }
    // seuils de décision : ≥ 90 / 80-90 / < 80
    {
      const mk = (ok: number, ko: number) => scoreRows([
        ...Array.from({ length: ok }, () => row("Film", "Film")),
        ...Array.from({ length: ko }, () => row("Film", "Série")),
      ]).decision;
      expect(mk(9, 1)).toBe("none");
      expect(mk(8, 2)).toBe("evaluate");
      expect(mk(79, 21)).toBe("needed");
    }
    // « Correct ? » explicite l'emporte sur la déduction
    {
      const s = scoreRows([row("Film", "Série", "Exacte", "oui"), row("Film", "Film", "Exacte", "✗")]);
      expect(s.correct).toBe(1);
    }
    // lignes sans type attendu valide : ignorées, signalées, jamais comptées juste
    {
      const s = scoreRows([row("", "Film"), row("anime VF", "Animé"), row("Film", "Film")]);
      expect(s).toMatchObject({ total: 1, skipped: 2, correct: 1 });
    }
    // aucune ligne exploitable : pas de taux, pas de décision
    {
      const s = scoreRows([]);
      expect(s).toMatchObject({ total: 0, ratePct: null, decision: "unknown" });
      expect(formatScore(s)).toContain("aucune ligne exploitable");
    }
    // le gabarit vierge de la doc ne produit aucune ligne exploitable
    {
      expect(scoreMarkdown(template).total).toBe(0);
    }
  });
});
