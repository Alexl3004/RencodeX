// libraryTypeTransfer.svelte.ts — export / import d'UN type de contenu de la bibliothèque, via les dialogues natifs.
// Même principe que presetTransfer : retour par le journal (`encoder.log`), exclusion partagée avec les autres transferts.
// Format et plan d'import : prefs/libraryTypeTransfer.ts. Un type personnalisé importé est AJOUTÉ (renommé si le nom existe) ;
// un type intégré importé REMPLACE le réglage actuel de ce type (confirmation demandée).

import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { encoder } from "#lib/stores/encoder.svelte";
import { exclusive } from "#lib/actions/configTransfer.svelte";
import type { LibraryTypeRef } from "#lib/stores/types";
import { typeLabel } from "#lib/stores/app/libraryWizardModel";
import { buildLibraryTypeFile, libraryTypeFileName, planLibraryTypeImport, readLibraryTypeFile } from "#lib/stores/prefs/libraryTypeTransfer";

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

/** Retourne la référence du type ajouté / remplacé (pour le sélectionner dans la liste), `null` sinon. */
export function importLibraryType(): Promise<LibraryTypeRef | null> {
  let result: LibraryTypeRef | null = null;
  return exclusive(async () => {
    try {
      const filePath = await open({ filters: FILTERS, multiple: false });
      if (!filePath || typeof filePath !== "string") return true; // annulé
      let raw: unknown;
      try {
        raw = JSON.parse(await readTextFile(filePath));
      } catch {
        encoder.log("Import du type impossible : fichier invalide — JSON illisible.", "error");
        return false;
      }
      const check = readLibraryTypeFile(raw);
      if (!check.ok) {
        encoder.log(`Import du type impossible : ${check.error}`, "error");
        return false;
      }
      const plan = planLibraryTypeImport(encoder.librarySort, check.file);
      if (!plan.ok) {
        encoder.log(`Import du type impossible : ${plan.error}`, "error");
        return false;
      }
      if (plan.action === "replace") {
        const go = await ask(`Le réglage actuel du type « ${plan.label} » (dossier, modèle, activation) sera remplacé par celui du fichier.`, {
          title: "Remplacer ce type ?", kind: "warning", okLabel: "Remplacer", cancelLabel: "Annuler",
        });
        if (!go) return true;
      }
      encoder.setLibrarySort(plan.config);
      result = plan.ref;
      encoder.log(
        plan.action === "replace" ? `Type « ${plan.label} » remplacé par celui du fichier.`
          : plan.renamedFrom ? `Type importé sous le nom « ${plan.label} » (« ${plan.renamedFrom} » existait déjà).`
          : `Type « ${plan.label} » importé.`,
        "success",
      );
      return true;
    } catch (e) {
      encoder.log(`Erreur import type : ${e}`, "error");
      return false;
    }
  }, true).then(() => result);
}
