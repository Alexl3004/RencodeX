// clearConfirm.svelte.ts — confirmation avant « Vider la liste » (tableau) et « Vider la session » (barre du haut, raccourci,
// menu contextuel), affichée par ClearConfirmModal (montée dans la page). `ask` renvoie une promesse : `true` si l'utilisateur
// confirme, `false` s'il annule. Même principe que presetImportConfirm. Liste vide : rien à perdre, pas de question (`true`).

export type ClearKind = "list" | "session";

interface Pending {
  kind: ClearKind;
  count: number;
  resolve: (ok: boolean) => void;
}

class ClearConfirmStore {
  current = $state.raw<Pending | null>(null);

  ask(kind: ClearKind, count: number): Promise<boolean> {
    if (count <= 0) return Promise.resolve(true);
    this.current?.resolve(false); // une demande en remplace une autre : l'ancienne est annulée
    return new Promise((resolve) => {
      this.current = { kind, count, resolve };
    });
  }

  answer(ok: boolean) {
    const c = this.current;
    this.current = null;
    c?.resolve(ok);
  }
}

export const clearConfirm = new ClearConfirmStore();

/** Textes de la modale (purs, testables). */
export function clearConfirmCopy(kind: ClearKind, count: number): { title: string; body: string; confirm: string } {
  const files = `${count} fichier${count > 1 ? "s" : ""}`;
  return kind === "session"
    ? {
        title: "Vider la session ?",
        body: `${files} ser${count > 1 ? "ont" : "a"} retiré${count > 1 ? "s" : ""} de la liste, avec le résumé et le journal. Vos fichiers sur le disque ne sont pas touchés. Ctrl+Z permet de restaurer la liste.`,
        confirm: "Vider la session",
      }
    : {
        title: "Vider la liste ?",
        body: `${files} ser${count > 1 ? "ont" : "a"} retiré${count > 1 ? "s" : ""} de la liste. Vos fichiers sur le disque ne sont pas touchés. Ctrl+Z permet de restaurer la liste.`,
        confirm: "Vider la liste",
      };
}
