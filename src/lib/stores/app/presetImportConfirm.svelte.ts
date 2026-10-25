// presetImportConfirm.svelte.ts — demande de confirmation d'un import de preset seul, affichée par PresetImportModal
// (montée dans la page). `confirm` renvoie une promesse : la stratégie choisie si l'utilisateur continue, `null` s'il
// annule. La modale lit `model`, recalculé à chaque changement de choix. Même principe que transferConfirm.

import { buildPresetImportModel, type PresetImportInput } from "../prefs/presetImportModel";
import type { PresetImportStrategy } from "../prefs/presetTransfer";

interface Pending {
  input: PresetImportInput;
  resolve: (strategy: PresetImportStrategy | null) => void;
}

class PresetImportConfirmStore {
  current = $state.raw<Pending | null>(null);
  /** Choix de l'utilisateur ; « Conserver les deux » d'abord : rien n'est écrasé tant qu'il ne l'a pas demandé. */
  strategy = $state<PresetImportStrategy>("rename");

  model = $derived(this.current ? buildPresetImportModel(this.current.input, this.strategy) : null);

  confirm(input: PresetImportInput): Promise<PresetImportStrategy | null> {
    this.current?.resolve(null); // une demande en remplace une autre : l'ancienne est annulée
    this.strategy = "rename";
    return new Promise((resolve) => {
      this.current = { input, resolve };
    });
  }

  select(strategy: PresetImportStrategy) {
    this.strategy = strategy;
  }

  answer(ok: boolean) {
    const c = this.current;
    // Stratégie réellement appliquée : celle que la modale affiche (un choix grisé retombe sur « rename »).
    const chosen = this.model?.choices.find((x) => x.checked)?.id ?? "rename";
    this.current = null;
    c?.resolve(ok ? chosen : null);
  }
}

export const presetImportConfirm = new PresetImportConfirmStore();
