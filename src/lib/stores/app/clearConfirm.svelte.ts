// clearConfirm.svelte.ts — confirmation avant « Vider la liste » (tableau), « Vider la session » (barre du haut, raccourci,
// menu contextuel), la suppression de recherches TMDB gardées (Paramètres › Détection, barre de menus) et « Annuler l'encodage » (bandeau, menu contextuel, barre des tâches), affichée par ClearConfirmModal
// (montée dans la page). `ask` renvoie une promesse : `true` si l'utilisateur
// confirme, `false` s'il annule. Même principe que presetImportConfirm. Liste vide : rien à perdre, pas de question (`true`).

export type ClearKind = "list" | "session" | "encoding" | "kept" | "kept-all" | "originals";

/** Ce qui a changé pendant que la question est affichée (l'encodage continue). */
export interface LiveQuestion {
  count: number;
  /** Fait survenu depuis la question (« X est terminé »). */
  news?: string;
  /** La question n'a plus d'objet : texte affiché à la place, avec un seul bouton. */
  over?: string;
}

interface Pending {
  kind: ClearKind;
  count: number;
  /** Phrase ajoutée au texte (ex. où sont les fichiers d'origine). */
  note?: string;
  /** Éléments concernés, listés dans la fenêtre. */
  items?: readonly string[];
  live?: () => LiveQuestion;
  resolve: (ok: boolean) => void;
}

class ClearConfirmStore {
  current = $state.raw<Pending | null>(null);

  ask(kind: ClearKind, count: number, note?: string, extra: Pick<Pending, "items" | "live"> = {}): Promise<boolean> {
    if (count <= 0) return Promise.resolve(true);
    this.current?.resolve(false); // une demande en remplace une autre : l'ancienne est annulée
    return new Promise((resolve) => {
      this.current = { kind, count, note, ...extra, resolve };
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
export function clearConfirmCopy(kind: ClearKind, count: number): { title: string; body: string; confirm: string; keep: string } {
  const files = `${count} fichier${count > 1 ? "s" : ""}`;
  if (kind === "encoding") {
    // `count` = fichiers encore à traiter (en cours + en file). « Annuler » serait ambigu à côté de « Annuler l'encodage ».
    return {
      title: "Annuler l'encodage ?",
      body: `Le fichier en cours est arrêté et sa sortie partielle supprimée ; ${count > 1 ? `les ${files} restants passent` : "il passe"} en « Annulé ». Les fichiers déjà terminés sont conservés.`,
      confirm: "Annuler l'encodage",
      keep: "Continuer",
    };
  }
  if (kind === "originals") {
    const many = count > 1;
    return {
      title: many ? `Mettre ${count} originaux à la Corbeille ?` : "Mettre l'original à la Corbeille ?",
      body: `${many ? "Chaque nouvelle vidéo est contrôlée" : "La nouvelle vidéo est contrôlée"} avant : au moindre doute, l'original reste à sa place. Vous pourrez récupérer ${many ? "les originaux" : "l'original"} tant que la Corbeille n'est pas vidée.`,
      confirm: "Mettre à la Corbeille",
      keep: "Garder",
    };
  }
  if (kind === "kept" || kind === "kept-all") {
    const many = count > 1;
    return {
      title: kind === "kept-all" ? "Vider les recherches gardées ?" : many ? `Supprimer ${count} recherches gardées ?` : "Supprimer cette recherche gardée ?",
      body: `${kind === "kept-all" ? `${many ? `Les ${count} recherches gardées seront supprimées` : "La recherche gardée sera supprimée"}, même masquée${many ? "s" : ""} par un filtre. ` : ""}C'est définitif : TMDB sera interrogé de nouveau pour ${many ? "ces titres" : "ce titre"}. Les fichiers déjà reconnus gardent leur type.`,
      confirm: kind === "kept-all" ? "Tout vider" : many ? `Supprimer (${count})` : "Supprimer",
      keep: "Annuler",
    };
  }
  return kind === "session"
    ? {
        title: "Vider la session ?",
        body: `${files} ser${count > 1 ? "ont" : "a"} retiré${count > 1 ? "s" : ""} de la liste, avec le résumé et le journal. Vos fichiers sur le disque ne sont pas touchés. Ctrl+Z permet de restaurer la liste.`,
        confirm: "Vider la session",
        keep: "Annuler",
      }
    : {
        title: "Vider la liste ?",
        body: `${files} ser${count > 1 ? "ont" : "a"} retiré${count > 1 ? "s" : ""} de la liste. Vos fichiers sur le disque ne sont pas touchés. Ctrl+Z permet de restaurer la liste.`,
        confirm: "Vider la liste",
        keep: "Annuler",
      };
}
