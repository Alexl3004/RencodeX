#!/usr/bin/env node
/**
 * Calcule le « Score global » d'un rapport de mesure rempli (docs/dev/mesure-detection.md).
 *
 *   npm run measure:score -- chemin/vers/mesure.md
 *
 * Lecture seule : le fichier n'est pas modifié, le bloc de résultat est écrit sur la sortie standard.
 * La logique est dans src/lib/inspector/detectionScore.ts (testée par vitest) ; Node ≥ 22.6 la charge
 * directement grâce à --experimental-strip-types (voir le script npm).
 */
import { readFileSync } from "node:fs";
import { formatScore, scoreMarkdown } from "../src/lib/inspector/detectionScore.ts";

const path = process.argv[2];
if (!path) {
  console.error("Usage : npm run measure:score -- <rapport.md>");
  process.exit(2);
}
let text;
try {
  text = readFileSync(path, "utf8");
} catch (e) {
  console.error(`Lecture impossible : ${e instanceof Error ? e.message : e}`);
  process.exit(2);
}
const score = scoreMarkdown(text);
console.log(formatScore(score));
process.exit(score.total === 0 ? 1 : 0);
