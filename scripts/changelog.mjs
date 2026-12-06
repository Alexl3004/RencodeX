#!/usr/bin/env node
// Note de version et CHANGELOG, utilisés par les workflows de release.
//
//   node scripts/changelog.mjs path <version>          → affiche le chemin de la note (échoue si elle manque)
//   node scripts/changelog.mjs add <version> [date]    → ajoute l'entrée de la version en tête de CHANGELOG.md
//
// La note d'une version X.Y.Z est docs/releases/X.Y.Z.md, ou docs/releases/X.Y.md pour X.Y.0.
// Elle commence par « # RenCodeX X.Y.Z — Titre », suivie d'un paragraphe d'introduction.
// `add` ne fait rien si l'entrée existe déjà (relance sans doublon).
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const REPO = "https://github.com/Alexl3004/RencodeX";
const CHANGELOG = "CHANGELOG.md";

function fail(msg) {
  console.error(`Erreur : ${msg}`);
  process.exit(1);
}

function notePath(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version ?? "");
  if (!m) fail(`version invalide « ${version ?? ""} » (attendu : X.Y.Z).`);
  const candidates = [`docs/releases/${version}.md`];
  if (m[3] === "0") candidates.push(`docs/releases/${m[1]}.${m[2]}.md`);
  const found = candidates.find((p) => existsSync(p));
  if (!found) fail(`note de version introuvable pour ${version} : créer ${candidates.join(" ou ")} sur main avant le bump.`);
  return found;
}

function readNote(path) {
  const lines = readFileSync(path, "utf8").replace(/\r\n/g, "\n").split("\n");
  const head = lines.findIndex((l) => l.startsWith("# "));
  if (head < 0) fail(`${path} : titre « # RenCodeX X.Y.Z — Titre » manquant.`);
  const title = lines[head].includes("—") ? lines[head].split("—").slice(1).join("—").trim() : "";
  const intro = lines.slice(head + 1).find((l) => l.trim() && !l.startsWith("#"));
  if (!intro) fail(`${path} : paragraphe d'introduction manquant sous le titre.`);
  return { title, intro: intro.trim() };
}

function add(version, date) {
  const path = notePath(version);
  const { title, intro } = readNote(path);
  const day = date ?? new Date().toISOString().slice(0, 10);
  const text = existsSync(CHANGELOG) ? readFileSync(CHANGELOG, "utf8").replace(/\r\n/g, "\n") : "# Historique des versions\n\n";
  const heading = `## [${version}](`;
  if (text.includes(heading)) {
    console.log(`${CHANGELOG} : entrée ${version} déjà présente, rien à faire.`);
    return;
  }
  const entry = [
    `## [${version}](${REPO}/releases/tag/v${version}) — ${day}${title ? ` · ${title}` : ""}`,
    "",
    intro,
    "",
    `Détail : [${path}](${path}).`,
    "",
    "",
  ].join("\n");
  const at = text.indexOf("\n## ");
  const out = at < 0 ? `${text.trimEnd()}\n\n${entry}` : `${text.slice(0, at + 1)}${entry}${text.slice(at + 1)}`;
  writeFileSync(CHANGELOG, out);
  console.log(`${CHANGELOG} : entrée ${version} ajoutée (${path}).`);
}

const [cmd, version, date] = process.argv.slice(2);
if (cmd === "path") console.log(notePath(version));
else if (cmd === "add") add(version, date);
else fail("usage : node scripts/changelog.mjs path <version> | add <version> [date]");
