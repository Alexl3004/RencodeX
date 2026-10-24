// autoOpenInfos.ts — décision pure : faut-il basculer l'inspecteur sur « Infos » quand un fichier
// vient de se terminer ? Aucune dépendance Svelte / DOM / Tauri : le store fournit l'état, ce module
// décide, les tests couvrent chaque raison de refus.
//
// Principe : la bascule est un CONFORT, jamais une interruption. Au moindre doute, on ne fait rien.
//   1. réglage activé (Paramètres › Notifications, activé par défaut) ;
//   2. l'événement porte un état FINAL affichable (terminé / en erreur) ;
//   3. le fichier est LA cible de l'inspecteur : focalisé ou seul sélectionné (targets === [path]) ;
//   4. l'onglet actif est « passif » (Pistes, l'onglet par défaut) : l'utilisateur qui travaille sur
//      Vérification / Chapitre / Commande / Aperçu / Configuration n'est jamais déplacé ;
//   5. aucun filtre de piste actif (l'utilisateur est en train d'inspecter une piste précise) ;
//   6. rien d'« occupé » : pas de fenêtre modale ouverte, pas de champ de saisie ayant le focus.

import type { InspectorTab } from "./inspectorModel";

/** Onglets que la bascule automatique a le droit de quitter (lecture passive). */
export const AUTO_OPEN_FROM_TABS: readonly InspectorTab[] = ["pistes"];

export type AutoOpenSkip =
  | "disabled"      // réglage coupé
  | "not-final"     // statut ni terminé ni en erreur (annulé, ignoré…)
  | "not-target"    // le fichier n'est pas l'unique cible de l'inspecteur
  | "already-open"  // déjà sur Infos : rien à faire
  | "other-tab"     // l'utilisateur est sur un autre onglet
  | "track-filter"  // un filtre de piste est posé
  | "busy-modal"    // une fenêtre modale est ouverte
  | "busy-editing"; // un champ de saisie a le focus

export type AutoOpenDecision = { open: true } | { open: false; reason: AutoOpenSkip };

export interface AutoOpenInput {
  enabled: boolean;
  /** Fichier qui vient de se terminer. */
  path: string;
  /** Statut du fichier APRÈS application de l'événement. */
  status: string;
  /** Cibles de l'inspecteur (`inspector.targets`). */
  targets: readonly string[];
  activeTab: InspectorTab;
  trackFilter: number | null;
  busy: BusyReason | null;
}

export type BusyReason = "modal" | "editing";

export function decideAutoOpenInfos(i: AutoOpenInput): AutoOpenDecision {
  if (!i.enabled) return { open: false, reason: "disabled" };
  if (i.status !== "done" && i.status !== "error") return { open: false, reason: "not-final" };
  if (i.targets.length !== 1 || i.targets[0] !== i.path) return { open: false, reason: "not-target" };
  if (i.activeTab === "infos") return { open: false, reason: "already-open" };
  if (!AUTO_OPEN_FROM_TABS.includes(i.activeTab)) return { open: false, reason: "other-tab" };
  if (i.trackFilter !== null) return { open: false, reason: "track-filter" };
  if (i.busy === "modal") return { open: false, reason: "busy-modal" };
  if (i.busy === "editing") return { open: false, reason: "busy-editing" };
  return { open: true };
}

// ── Sonde « utilisateur occupé » ─────────────────────────────────────────────

/** Vue minimale du document, pour tester sans DOM. */
export interface BusyProbeInput {
  /** Élément ayant le focus (ou null / body). */
  active: { tagName: string; isContentEditable?: boolean; type?: string } | null;
  /** Une fenêtre `role="dialog"` modale est dans le DOM. */
  hasModal: boolean;
}

/** Types d'<input> qui n'attendent pas de saisie de texte (cases, boutons…). */
const NON_TEXT_INPUT = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);

export function busyReason(p: BusyProbeInput): BusyReason | null {
  if (p.hasModal) return "modal";
  const a = p.active;
  if (!a) return null;
  const tag = a.tagName.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT" || a.isContentEditable) return "editing";
  if (tag === "INPUT" && !NON_TEXT_INPUT.has((a.type ?? "text").toLowerCase())) return "editing";
  return null;
}

/** Lit l'état réel du document (seule fonction qui touche au DOM). */
export function probeDocument(doc: Document | undefined = typeof document !== "undefined" ? document : undefined): BusyReason | null {
  if (!doc) return null;
  const el = doc.activeElement as HTMLElement | null;
  return busyReason({
    active: el && el !== doc.body
      ? { tagName: el.tagName, isContentEditable: el.isContentEditable, type: (el as HTMLInputElement).type }
      : null,
    hasModal: !!doc.querySelector('[role="dialog"][aria-modal="true"]'),
  });
}
