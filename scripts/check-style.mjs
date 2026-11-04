#!/usr/bin/env node
/**
 * Garde-fou de style (CI) : empêche d'AJOUTER de la dette visuelle.
 *
 * Règles (comptées par fichier .svelte sous src/) :
 *   hex            littéral de couleur hexadécimale (#fff, #1a1a1a…) : utiliser un token var(--color-*)
 *   style-color    style="…" statique posant color / background / border / fill / stroke / outline / box-shadow
 *                  (restent autorisés : les styles dynamiques — valeurs en {…} : positions, tailles, couleurs choisies
 *                  par l'utilisateur comme les pastilles du ThemePicker — qui ne peuvent pas être des classes)
 *   tw-arbitrary   valeur arbitraire Tailwind (w-[14px], text-[length:…]) : préférer un token ou une classe
 *   raw-button     <button> brut : utiliser <Button> (src/ui/base) ; la dette existante est figée, pas d'ajout
 *   svelte-ignore  suppression d'avertissement a11y/Svelte (<!-- svelte-ignore … -->) : à corriger plutôt que masquer
 *   cursor-pointer `cursor: pointer` / `cursor-pointer` hors `a[href]` : le curseur est une flèche partout (style Explorateur)
 *   select         <select> natif : à remplacer par le ComboBox Fluent (consolidation) ; la dette existante est figée
 *   color-mix-badge `color-mix(` dans une règle de badge / chip / pill / tag : fonds teintés interdits (audit UI, quick win 5)
 *   box-shadow     `box-shadow` hors tokens (`var(--shadow-*)` / `var(--sh-*)`) ou `none`
 *   icon-small     icône Lucide (composant en majuscule) à `w-3` / `w-3.5` ou `size={10…14}` : la cible est 16 px (`.ico`, audit design D3) ;
 *                  la dette existante est figée, pas d'ajout
 *
 * Les quatre dernières règles (et cursor-pointer / box-shadow / color-mix-badge) scannent aussi les .css sous src/
 * (hors src/app.css, qui DÉFINIT les tokens).
 *
 * Fonctionnement « cliquet » : scripts/style-baseline.json fige le nombre actuel de violations par
 * fichier. Le contrôle échoue si un fichier dépasse sa base (ou si un nouveau fichier en a).
 * Quand la dette baisse, lancer `npm run check:style -- --update` pour resserrer la base.
 *
 * Exceptions légitimes : `style-allow` dans un commentaire de la MÊME ligne, ou `style-allow-file: raison`
 * n'importe où dans le fichier (hex et tw-arbitrary). À justifier (couleurs de marque, données utilisateur).
 */
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const SRC = join(ROOT, "src");
const BASELINE = join(ROOT, "scripts", "style-baseline.json");
const update = process.argv.includes("--update");

/** Blocs de styles d'un fichier : <style> d'un .svelte, ou tout le .css. */
function styleBlocks(file, text) {
  if (file.endsWith(".css")) return [{ text, offset: 0 }];
  const out = [];
  for (const m of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) out.push({ text: m[1], offset: m.index + m[0].indexOf(m[1]) });
  return out;
}

const RULES = {
  hex: {
    re: /(?<!href=["'])(?<![&\w])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g,
    hint: "littéral hex → var(--color-*) (ou token dans @theme de app.css)",
  },
  "style-color": {
    re: /\bstyle="([^"]*)"/gs,
    test: (m) => !m[1].includes("{") && /(?:^|[;\s{])(?:color|background(?:-color)?|border(?:-[a-z]+)*|fill|stroke|outline|box-shadow)\s*:/.test(m[1]),
    hint: 'style="" de couleur → classe utilitaire (bg-field, text-subtext…) ou composant base',
  },
  "tw-arbitrary": {
    re: /(?<=[\s"'`:])(?:[a-z0-9-]+:)*-?[a-z][a-z0-9-]*-\[[^\]\s]+\]/g,
    hint: "valeur arbitraire Tailwind → token @theme (text-2xs, rounded-ctl…) ou classe CSS",
  },
  "raw-button": {
    re: /<button\b/g,
    hint: "<button> brut → <Button> de src/ui/base (variante, taille, focus et états cohérents)",
  },
  "svelte-ignore": {
    // Vit dans un commentaire : on scanne le texte brut, pas le texte sans commentaires.
    raw: true,
    re: /svelte-ignore\s+[a-z_]+/g,
    hint: "svelte-ignore → corriger la cause (label, rôle clavier…) plutôt que masquer l'avertissement",
  },
  "cursor-pointer": {
    css: true,
    re: /\bcursor\s*:\s*pointer\b|\bcursor-pointer\b/g,
    // Seul `a[href]` garde la main (même ligne ou sélecteur de la règle).
    test: (m, ctx) => !/a\[href\]|a:(?:any-)?link/.test(ctx.line),
    hint: "cursor: pointer interdit hors a[href] → laisser le curseur par défaut (flèche)",
  },
  select: {
    re: /<select\b/g,
    hint: "<select> natif → ComboBox Fluent (consolidation) ; ne pas en ajouter",
  },
  "color-mix-badge": {
    css: true,
    blocks: (text) => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => /badge|chip|pill|(?:^|[^a-z])tag(?:[^a-z]|$)/i.test(m[1]) && /color-mix\(/.test(m[2]))
      .map((m) => ({ index: m.index + m[1].length - m[1].trimStart().length, text: m[1].trim().slice(-60) })),
    hint: "color-mix dans un badge / chip / pill → fond neutre (token), pas de teinte sémantique",
  },
  "icon-small": {
    // Balise de composant (`<Check …>`) dont l'attribut class contient w-3 / w-3.5, ou dont `size` vaut 10 à 14.
    re: /<(?!Loader\b)[A-Z][A-Za-z0-9]*\b(?:[^<>{}]|\{[^{}]*\})*?(?:\bclass="[^"]*\bw-3(?:\.5)?\b[^"]*"|\bsize=\{(?:1[0-4])\})/g,
    hint: "icône < 16 px → classe .ico (16 px) ; .ico-sm (14 px) pour les cas denses justifiés",
  },
  "box-shadow": {
    css: true,
    re: /\bbox-shadow\s*:\s*([^;}\n]+)/g,
    test: (m) => !/^(?:none|inherit|initial|unset)\b|^var\(--(?:shadow|sh)-/.test(m[1].trim()),
    hint: "box-shadow hors tokens → var(--shadow-menu | --shadow-modal | --shadow-focus | --shadow-mark) ou none",
  },
};

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if ((p.endsWith(".svelte") || p.endsWith(".css")) && p !== join(SRC, "app.css")) out.push(p);
  }
  return out;
}

/** Remplace les commentaires par des espaces (conserve les numéros de ligne). */
function stripComments(src) {
  const blank = (m) => m.replace(/[^\n]/g, " ");
  return src
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/^[ \t]*\/\/.*$/gm, blank);
}

const lineOf = (text, idx) => text.slice(0, idx).split("\n").length;

const found = {}; // rule → file → [{line, text}]
for (const file of walk(SRC)) {
  const rel = relative(ROOT, file).split(sep).join("/");
  const raw = readFileSync(file, "utf8");
  const rawLines = raw.split("\n");
  const text = stripComments(raw);
  const allowFile = /style-allow-file/.test(raw);
  const isCss = file.endsWith(".css");
  for (const [rule, def] of Object.entries(RULES)) {
    if (isCss && !def.css) continue; // les règles historiques ne regardent que les .svelte
    const scanned = def.raw ? raw : text;
    const hits = [];
    if (def.blocks) {
      for (const b of styleBlocks(file, scanned)) for (const h of def.blocks(b.text)) hits.push({ index: b.offset + h.index, text: h.text });
    } else {
      for (const m of scanned.matchAll(def.re)) {
        const line = lineOf(scanned, m.index);
        if (def.test && !def.test(m, { line: rawLines[line - 1] ?? "" })) continue;
        hits.push({ index: m.index, text: m[0].replace(/\s+/g, " ").slice(0, 80) });
      }
    }
    for (const h of hits) {
      const line = lineOf(scanned, h.index);
      if (rule !== "style-color" && (allowFile || /style-allow/.test(rawLines[line - 1] ?? ""))) continue;
      ((found[rule] ??= {})[rel] ??= []).push({ line, text: h.text });
    }
  }
}

const counts = Object.fromEntries(
  Object.keys(RULES).map((r) => [
    r,
    Object.fromEntries(Object.entries(found[r] ?? {}).map(([f, l]) => [f, l.length]).sort(([a], [b]) => a.localeCompare(b))),
  ]),
);

if (update) {
  writeFileSync(BASELINE, JSON.stringify(counts, null, 2) + "\n");
  const total = Object.values(counts).reduce((n, o) => n + Object.values(o).reduce((a, b) => a + b, 0), 0);
  console.log(`style-baseline.json mis à jour (${total} violation(s) tolérée(s)).`);
  process.exit(0);
}

const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : {};
let errors = 0;
let improvable = 0;
for (const rule of Object.keys(RULES)) {
  for (const [file, lines] of Object.entries(found[rule] ?? {})) {
    const allowed = base[rule]?.[file] ?? 0;
    if (lines.length > allowed) {
      errors++;
      console.error(`✖ [${rule}] ${file} : ${lines.length} (autorisé : ${allowed}) — ${RULES[rule].hint}`);
      for (const l of lines.slice(-(lines.length - allowed)).slice(0, 8)) console.error(`    ligne ${l.line} : ${l.text}`);
    }
  }
  for (const [file, allowed] of Object.entries(base[rule] ?? {})) {
    if ((found[rule]?.[file]?.length ?? 0) < allowed) improvable++;
  }
}

if (errors) {
  console.error(`\n${errors} fichier(s) dépassent la base. Corrigez, ou (exception justifiée) ajoutez « style-allow » en commentaire sur la ligne.`);
  process.exit(1);
}
console.log("check:style OK" + (improvable ? ` — ${improvable} entrée(s) de la base peuvent être resserrées (npm run check:style -- --update).` : "."));
