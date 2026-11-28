// endActionModel.ts — action de fin de file (veille, veille prolongée, arrêt) : identifiants et textes, purs et testables.
// L'état vit côté Rust (services/end_action.rs) ; le store `endAction` le reflète.

export type EndActionId = "none" | "sleep" | "hibernate" | "shutdown";

export interface EndActionOption {
  id: EndActionId;
  label: string;
}

/** Choix proposés, dans l'ordre d'affichage. La veille prolongée n'est proposée que si Windows l'a activée. */
export function endActionOptions(hibernateAvailable: boolean): EndActionOption[] {
  const all: EndActionOption[] = [
    { id: "none", label: "Rien" },
    { id: "sleep", label: "Mise en veille" },
    { id: "hibernate", label: "Veille prolongée" },
    { id: "shutdown", label: "Arrêt du PC" },
  ];
  return hibernateAvailable ? all : all.filter((o) => o.id !== "hibernate");
}

export function endActionLabel(id: EndActionId): string {
  return endActionOptions(true).find((o) => o.id === id)?.label ?? "Rien";
}

export function isEndActionId(v: unknown): v is EndActionId {
  return v === "none" || v === "sleep" || v === "hibernate" || v === "shutdown";
}

/** Textes de la fenêtre de compte à rebours. */
export function countdownCopy(id: EndActionId, secs: number): { title: string; body: string; now: string } {
  const s = Math.max(0, Math.ceil(secs));
  const what =
    id === "shutdown" ? "Le PC va s'éteindre."
    : id === "hibernate" ? "Le PC va passer en veille prolongée."
    : "Le PC va se mettre en veille.";
  return {
    title: `${endActionLabel(id)} dans ${s} s`,
    body: `Le lot est terminé. ${what} Annulez pour le garder allumé.`,
    now: id === "shutdown" ? "Éteindre maintenant" : "Maintenant",
  };
}
