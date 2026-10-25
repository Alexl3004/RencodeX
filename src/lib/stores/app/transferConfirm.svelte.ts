// transferConfirm.svelte.ts — demande de confirmation d'un export / import de configuration, affichée par
// ConfigTransferModal (montée dans la page). `confirm` renvoie une promesse : la sélection finale (sections cochées
// dans la modale) si l'utilisateur continue, `null` s'il annule. La modale lit `model` (recalculé à chaque case cochée).

import type { SectionId, SectionPreview } from "../prefs/configTransfer";
import { buildTransferConfirm, type TransferMode, type TransferSelection } from "../prefs/transferConfirmModel";

export type FinalSelection = Record<SectionId, boolean>;

interface Pending {
  mode: TransferMode;
  previews: readonly SectionPreview[];
  ctx: { sourceLine?: string; plainToken?: boolean };
  resolve: (sel: FinalSelection | null) => void;
}

class TransferConfirmStore {
  current = $state.raw<Pending | null>(null);
  /** Cases cochées (modifiées par la modale). */
  selection = $state<TransferSelection>({});

  model = $derived(
    this.current ? buildTransferConfirm(this.current.mode, this.current.previews, this.selection, this.current.ctx) : null,
  );

  confirm(
    mode: TransferMode,
    previews: readonly SectionPreview[],
    initial: TransferSelection,
    ctx: Pending["ctx"] = {},
  ): Promise<FinalSelection | null> {
    this.current?.resolve(null); // une demande en remplace une autre : l'ancienne est annulée
    this.selection = { ...initial };
    return new Promise((resolve) => {
      this.current = { mode, previews, ctx, resolve };
    });
  }

  toggle(id: SectionId) {
    this.selection = { ...this.selection, [id]: !this.selection[id] };
  }

  /** Coche (ou décoche) toutes les sections présentes dans le fichier. */
  setAll(value: boolean) {
    const next: TransferSelection = {};
    for (const p of this.current?.previews ?? []) next[p.id] = value && p.available;
    this.selection = next;
  }

  answer(ok: boolean) {
    const c = this.current;
    const sel = { ...this.selection } as FinalSelection;
    this.current = null;
    c?.resolve(ok ? sel : null);
  }
}

export const transferConfirm = new TransferConfirmStore();
