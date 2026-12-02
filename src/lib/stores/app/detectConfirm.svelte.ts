// detectConfirm.svelte.ts — confirmation avant de lancer une détection TMDB depuis l'inspecteur (onglet Détection) :
// « Détecter » (forcée) et « Actualiser les métadonnées ». Affichée par DetectConfirmModal (montée dans la page).
// `ask` renvoie une promesse : `true` si l'utilisateur valide, `false` s'il annule. « Ne plus demander » coupe la
// question ; elle se réactive dans Paramètres › Détection. Mémorisé localement (réglage de confort de ce poste).

export type DetectKind = "detect" | "refresh";

interface Pending {
  kind: DetectKind;
  count: number;
  resolve: (ok: boolean) => void;
}

const LS_KEY = "rencodex.detection.confirm";

function loadEnabled(): boolean {
  try {
    return typeof localStorage === "undefined" || localStorage.getItem(LS_KEY) !== "off";
  } catch {
    return true;
  }
}

class DetectConfirmStore {
  current = $state.raw<Pending | null>(null);
  /** Demander avant chaque détection lancée depuis l'inspecteur. */
  enabled = $state(loadEnabled());

  setEnabled(v: boolean) {
    this.enabled = v;
    try { localStorage.setItem(LS_KEY, v ? "on" : "off"); } catch { /* stockage indisponible : réglage de la session seulement */ }
  }

  ask(kind: DetectKind, count: number): Promise<boolean> {
    if (count <= 0) return Promise.resolve(false);
    if (!this.enabled) return Promise.resolve(true);
    this.current?.resolve(false); // une demande en remplace une autre : l'ancienne est annulée
    return new Promise((resolve) => {
      this.current = { kind, count, resolve };
    });
  }

  answer(ok: boolean, dontAskAgain = false) {
    const c = this.current;
    this.current = null;
    if (ok && dontAskAgain) this.setEnabled(false);
    c?.resolve(ok);
  }
}

export const detectConfirm = new DetectConfirmStore();

/** Textes de la modale (purs, testables). */
export function detectConfirmCopy(kind: DetectKind, count: number): { title: string; body: string; confirm: string } {
  const files = count > 1 ? `${count} fichiers` : "ce fichier";
  return kind === "detect"
    ? {
        title: "Lancer la détection ?",
        body: `TMDB sera interrogé pour ${files}, même si la détection automatique est désactivée. Le type d'œuvre, le titre et l'année détectés peuvent changer, et avec eux le nom de sortie. Une correction faite à la main est conservée.`,
        confirm: count > 1 ? `Détecter ${count} fichiers` : "Détecter",
      }
    : {
        title: "Actualiser les métadonnées ?",
        body: `La recherche TMDB sera relancée pour ${files}, sans le cache. Le type d'œuvre, le titre et l'année peuvent changer, et avec eux le nom de sortie. Une correction faite à la main est conservée.`,
        confirm: count > 1 ? `Actualiser ${count} fichiers` : "Actualiser",
      };
}
