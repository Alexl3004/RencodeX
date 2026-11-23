// libraryTypeTransfer.svelte.ts — export / import d'UN type de contenu de la bibliothèque, via les dialogues natifs.
// Même principe que presetTransfer : retour par le journal (`encoder.log`), exclusion partagée avec les autres transferts.
// Format et plan d'import : prefs/libraryTypeTransfer.ts. Un type personnalisé importé est AJOUTÉ (renommé si le nom existe) ;
// un type intégré importé REMPLACE le réglage actuel de ce type (une confirmation pour tout le lot).

import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { encoder } from "#lib/stores/encoder.svelte";
import { exclusive } from "#lib/actions/configTransfer.svelte";
import type { LibraryTypeRef } from "#lib/stores/types";
import { typeLabel } from "#lib/stores/app/libraryWizardModel";
import {
  buildLibraryTypeFile, buildLibraryTypesFile, libraryTypeFileName, libraryTypesFileName, planLibraryTypesImport,
  readLibraryTypeEntries, type LibraryTypeEntry,
} from "#lib/stores/prefs/libraryTypeTransfer";

const FILTERS = [{ name: "Type de contenu RencodeX", extensions: ["json"] }];

/** `false` si l'export a échoué, `true` s'il a abouti ou été annulé. */
export function exportLibraryType(ref: LibraryTypeRef): Promise<boolean> {
  return exclusive(async () => {
    try {
      const cfg = encoder.librarySort;
      const file = buildLibraryTypeFile(cfg, ref);
      if (!file) {
        encoder.log("Export du type impossible : type introuvable.", "error");
        return false;
      }
      const label = typeLabel(cfg, ref);
      const filePath = await save({ defaultPath: libraryTypeFileName(label), filters: FILTERS });
      if (!filePath) return true; // annulé
      await writeTextFile(filePath, JSON.stringify(file, null, 2));
      encoder.log(`Type « ${label} » exporté → ${filePath}`, "success");
      return true;
    } catch (e) {
      encoder.log(`Erreur export type : ${e}`, "error");
      return false;
    }
  }, true);
}

// ── Par lot ──────────────────────────────────────────────────────────────────

/** Exporte plusieurs types dans un seul fichier (un seul type : format unitaire d'origine). */
export function exportLibraryTypes(refs: readonly LibraryTypeRef[]): Promise<boolean> {
  return exclusive(async () => {
    try {
      const cfg = encoder.librarySort;
      const file = buildLibraryTypesFile(cfg, refs);
      if (!file) return true;
      const labels = refs.map((r) => typeLabel(cfg, r));
      const filePath = await save({ defaultPath: libraryTypesFileName(labels), filters: FILTERS });
      if (!filePath) return true;
      await writeTextFile(filePath, JSON.stringify(file, null, 2));
      encoder.log(`${labels.length > 1 ? `${labels.length} types exportés` : `Type « ${labels[0]} » exporté`} → ${filePath}`, "success");
      return true;
    } catch (e) {
      encoder.log(`Erreur export types : ${e}`, "error");
      return false;
    }
  }, true);
}

/** Types d'un fichier choisi par l'utilisateur (format unitaire ou lot) ; `null` si annulé ou illisible (erreur au journal). */
export async function readLibraryTypesFromDisk(): Promise<LibraryTypeEntry[] | null> {
  const filePath = await open({ filters: FILTERS, multiple: false });
  if (!filePath || typeof filePath !== "string") return null;
  let raw: unknown;
  try {
    raw = JSON.parse(await readTextFile(filePath));
  } catch {
    encoder.log("Import des types impossible : fichier invalide — JSON illisible.", "error");
    return null;
  }
  const check = readLibraryTypeEntries(raw);
  if (!check.ok) { encoder.log(`Import des types impossible : ${check.error}`, "error"); return null; }
  return check.entries;
}

/** Importe les types choisis. Les types intégrés remplacent le réglage actuel : une seule confirmation pour tous. */
export async function applyLibraryTypesImport(entries: readonly LibraryTypeEntry[]): Promise<LibraryTypeRef | null> {
  const replaced = entries.filter((e) => e.builtin).map((e) => e.type.name);
  if (replaced.length) {
    const go = await ask(
      `Le réglage actuel (dossier, modèle, activation) de ${replaced.map((n) => `« ${n} »`).join(", ")} sera remplacé par celui du fichier.`,
      { title: replaced.length > 1 ? "Remplacer ces types ?" : "Remplacer ce type ?", kind: "warning", okLabel: "Remplacer", cancelLabel: "Annuler" },
    );
    if (!go) return null;
  }
  const plan = planLibraryTypesImport(encoder.librarySort, entries);
  if (plan.done.length) encoder.setLibrarySort(plan.config);
  for (const d of plan.done) {
    encoder.log(
      d.action === "replace" ? `Type « ${d.label} » remplacé par celui du fichier.`
        : d.renamedFrom ? `Type importé sous le nom « ${d.label} » (« ${d.renamedFrom} » existait déjà).`
        : `Type « ${d.label} » importé.`,
      "success",
    );
  }
  for (const err of plan.errors) encoder.log(`Import du type impossible : ${err}`, "error");
  return plan.done.at(-1)?.ref ?? null;
}
