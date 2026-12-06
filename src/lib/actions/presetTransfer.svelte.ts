// presetTransfer.svelte.ts — export / import d'UN SEUL preset d'encodage, via les dialogues natifs.
//
// Export : « Exporter… » du menu contextuel de la liste des préréglages → fichier JSON (format : prefs/presetTransfer.ts).
// Import : « Importer un préréglage… » (liste des préréglages, menu Encodage › Presets ▸) → fichier choisi, validé, puis, AVANT
// d'écrire quoi que ce soit, la modale PresetImportModal montre le conflit de nom éventuel et ce que donne chaque choix.
// Le préréglage importé est ajouté aux préréglages personnels ; il n'est ni appliqué ni activé. Le retour (succès, erreur) passe
// par le journal de l'application (`encoder.log`), comme l'export / import de configuration, dont l'exclusion est partagée
// (`exclusive`) : pas d'import de preset pendant qu'une configuration s'importe, et inversement.

import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { encoder } from "#lib/stores/encoder.svelte";
import { exclusive } from "#lib/actions/configTransfer.svelte";
import { presetImportConfirm } from "#lib/stores/app/presetImportConfirm.svelte";
import { buildPresetFile, presetFileName, readPresetFile } from "#lib/stores/prefs/presetTransfer";

const FILTERS = [{ name: "Préréglage RencodeX", extensions: ["json"] }];

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

/** Exporte le préréglage `id` (intégré modifié ou personnel). `false` si l'export a échoué, `true` s'il a abouti ou été annulé. */
export function exportPreset(id: string): Promise<boolean> {
  return exclusive(async () => {
    try {
      const p = encoder.allEncodePresets().find((x) => x.id === id);
      if (!p) {
        encoder.log("Export du préréglage impossible : préréglage introuvable.", "error");
        return false;
      }
      const filePath = await save({ defaultPath: presetFileName(p.label), filters: FILTERS });
      if (!filePath) return true; // annulé
      await writeTextFile(filePath, JSON.stringify(buildPresetFile(p), null, 2));
      encoder.log(`Préréglage « ${p.label} » exporté → ${filePath}`, "success");
      return true;
    } catch (e) {
      encoder.log(`Erreur export préréglage : ${e}`, "error");
      return false;
    }
  }, true);
}

/**
 * Choisit un fichier de preset, le valide, demande confirmation (aperçu du conflit de nom), puis l'ajoute.
 * `false` seulement si le fichier n'est pas exploitable (message au journal) ; annuler n'est pas une erreur.
 */
export function importPresetFromFile(): Promise<boolean> {
  return exclusive(async () => {
    try {
      const filePath = await open({ filters: FILTERS, multiple: false });
      if (!filePath || typeof filePath !== "string") return true; // annulé

      let raw: unknown;
      try {
        raw = JSON.parse(await readTextFile(filePath));
      } catch {
        encoder.log("Import du préréglage impossible : fichier invalide — JSON illisible.", "error");
        return false;
      }
      const check = readPresetFile(raw);
      if (!check.ok) {
        encoder.log(`Import du préréglage impossible : ${check.error}`, "error");
        return false;
      }

      const strategy = await presetImportConfirm.confirm({
        presets: encoder.allEncodePresets(),
        incoming: check.preset,
        sourceLine: `Exporté le ${formatDate(check.exportedAt)} · schéma v${check.version}`,
      });
      if (!strategy) return true; // annulé

      const plan = encoder.importEncodePreset(check.preset, strategy);
      const label = plan.preset.label;
      if (plan.action === "overwrite") {
        encoder.log(`Préréglage « ${plan.replaces!.label} » remplacé par celui du fichier${plan.renamedFrom ? ` (renommé « ${label} »)` : ""}.`, "success");
      } else if (plan.renamedFrom) {
        encoder.log(`Préréglage importé sous le nom « ${label} » (« ${plan.renamedFrom} » existait déjà).`, "success");
      } else {
        encoder.log(`Préréglage « ${label} » importé.`, "success");
      }
      return true;
    } catch (e) {
      encoder.log(`Erreur import préréglage : ${e}`, "error");
      return false;
    }
  }, true);
}
