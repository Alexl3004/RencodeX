// detectionScore.ts — calcul du « Score global » de docs/dev/mesure-detection.md à partir du tableau rempli.
//
// Pur et SANS import (exécutable tel quel par `node --experimental-strip-types`, voir
// `scripts/score-detection.mjs`) : les libellés sont recopiés ici, un test vérifie qu'ils restent
// identiques à `PROFILE_LABELS`.
//
// Colonnes du tableau : Fichier | Type attendu | Type obtenu | Source | Confiance | Correct ?
//  - « Type attendu » doit être l'un des cinq libellés ci-dessous (la catégorie libre — « anime VF »,
//    « Pixar »… — va dans Notes ou dans le nom du fichier).
//  - « Correct ? » vide = déduit (attendu == obtenu) ; « ✓ / oui » et « ✗ / non » forcent le verdict.

export const SCORE_LABELS = ["Film", "Série", "Animé", "Film d'animation", "Série d'animation"] as const;
export type ScoreLabel = (typeof SCORE_LABELS)[number];

const ANIMATION_LABELS: readonly string[] = ["Film d'animation", "Série d'animation"];
const YES = new Set(["✓", "oui", "o", "yes", "y", "ok", "1", "x✓"]);
const NO = new Set(["✗", "✘", "non", "n", "no", "0", "ko"]);

export interface ScoreRow {
  file: string;
  expected: string;
  obtained: string;
  source: string;
  confidence: string;
  correct: string;
}

export interface Score {
  total: number;
  /** Lignes ignorées faute de « Type attendu » valide ou de « Type obtenu ». */
  skipped: number;
  correct: number;
  ratePct: number | null;
  falsePositiveAnime: number;
  falseNegativeAnime: number;
  falsePositiveAnimation: number;
  falseNegativeAnimation: number;
  ambiguous: number;
  unreachable: number;
  /** Fichiers dont le type attendu est Animé ou animation, et part de ceux mal résolus (critère du plan, > 10 %). */
  animeFamilyTotal: number;
  animeFamilyWrongPct: number | null;
  decision: "none" | "evaluate" | "needed" | "unknown";
}

const norm = (s: string): string => s.normalize("NFC").trim().replace(/’/g, "'");
const canon = (s: string): string => norm(s).toLowerCase();

/** Cherche les lignes du tableau placé sous « ## Jeu de test ». Tolère les `\|` échappés. */
export function parseRows(markdown: string): ScoreRow[] {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+jeu de test/i.test(l));
  if (start < 0) return [];
  const rows: ScoreRow[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (/^##\s/.test(line)) break;
    if (!line.startsWith("|")) continue;
    const cells = line
      .replace(/\\\|/g, "\u0000")
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((c) => norm(c.replace(/\u0000/g, "|")));
    if (cells.length < 6) continue;
    if (/^:?-{2,}:?$/.test(cells[0].replace(/\s/g, ""))) continue; // ligne de séparation
    if (canon(cells[0]) === "fichier") continue; // en-tête
    const [file, expected, obtained, source, confidence, correct] = cells;
    rows.push({ file, expected, obtained, source, confidence, correct });
  }
  return rows;
}

const labelOf = (s: string): ScoreLabel | null => SCORE_LABELS.find((l) => canon(l) === canon(s)) ?? null;

export function scoreRows(rows: readonly ScoreRow[]): Score {
  const s: Score = {
    total: 0, skipped: 0, correct: 0, ratePct: null,
    falsePositiveAnime: 0, falseNegativeAnime: 0, falsePositiveAnimation: 0, falseNegativeAnimation: 0,
    ambiguous: 0, unreachable: 0, animeFamilyTotal: 0, animeFamilyWrongPct: null, decision: "unknown",
  };
  let familyWrong = 0;
  for (const r of rows) {
    const exp = labelOf(r.expected);
    const got = labelOf(r.obtained);
    if (!exp || !got) { s.skipped++; continue; }
    s.total++;
    const c = canon(r.confidence);
    if (c.startsWith("ambig")) s.ambiguous++;
    if (c.startsWith("injoign") || c.startsWith("unreach")) s.unreachable++;
    const mark = canon(r.correct);
    const ok = YES.has(mark) ? true : NO.has(mark) ? false : exp === got;
    if (ok) s.correct++;
    if (got === "Animé" && exp !== "Animé") s.falsePositiveAnime++;
    if (exp === "Animé" && got !== "Animé") s.falseNegativeAnime++;
    if (ANIMATION_LABELS.includes(got) && !ANIMATION_LABELS.includes(exp)) s.falsePositiveAnimation++;
    if (ANIMATION_LABELS.includes(exp) && !ANIMATION_LABELS.includes(got)) s.falseNegativeAnimation++;
    if (exp === "Animé" || ANIMATION_LABELS.includes(exp)) {
      s.animeFamilyTotal++;
      if (!ok) familyWrong++;
    }
  }
  if (s.total > 0) {
    s.ratePct = Math.round((s.correct / s.total) * 1000) / 10;
    s.decision = s.ratePct >= 90 ? "none" : s.ratePct >= 80 ? "evaluate" : "needed";
  }
  if (s.animeFamilyTotal > 0) s.animeFamilyWrongPct = Math.round((familyWrong / s.animeFamilyTotal) * 1000) / 10;
  return s;
}

export const scoreMarkdown = (markdown: string): Score => scoreRows(parseRows(markdown));

const pct = (v: number | null): string => (v === null ? "—" : `${v} %`);

/** Bloc prêt à recoller dans « Score global » + « Décision AniList » (l'utilisateur coche, ce texte recommande). */
export function formatScore(s: Score): string {
  const reco: Record<Score["decision"], string> = {
    none: "taux ≥ 90 % : pas de 2ᵉ base nécessaire",
    evaluate: "taux 80-90 % : évaluer AniList sur les cas mal résolus",
    needed: "taux < 80 % : AniList nécessaire",
    unknown: "aucune ligne exploitable (« Type attendu » = Film, Série, Animé, Film d'animation ou Série d'animation)",
  };
  const family = s.animeFamilyTotal === 0
    ? "—"
    : `${pct(s.animeFamilyWrongPct)} (sur ${s.animeFamilyTotal} fichier${s.animeFamilyTotal > 1 ? "s" : ""} attendus Animé ou animation ; le plan d'origine retient AniList au-delà de 10 %)`;
  return [
    "## Score global",
    "",
    `- Fichiers corrects : ${s.correct} / ${s.total}`,
    `- Taux de bonne détection : ${pct(s.ratePct)}`,
    `- Faux positifs « Animé » : ${s.falsePositiveAnime}`,
    `- Faux négatifs « Animé » : ${s.falseNegativeAnime}`,
    `- Faux positifs « Animation » : ${s.falsePositiveAnimation}`,
    `- Faux négatifs « Animation » : ${s.falseNegativeAnimation}`,
    `- Indécis (confidence ambiguous) : ${s.ambiguous}`,
    `- Unreachable : ${s.unreachable}`,
    "",
    `Animés / animation mal résolus : ${family}`,
    s.skipped > 0 ? `Lignes ignorées (type attendu ou obtenu vide ou inconnu) : ${s.skipped}` : "",
    "",
    `Recommandation : ${reco[s.decision]}.`,
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}
