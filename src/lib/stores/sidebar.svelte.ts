// sidebar.svelte.ts
// État « barre latérale réduite (icônes seules) » partagé par toutes les barres
// internes (Dashboard, Paramètres, Encodage, Nommage, Logs). Persisté localement.
// Lecture : composants de barre latérale · Écriture : SidebarToggle.

export const SIDEBAR_STORAGE_KEY = "rencodex.sidebar.collapsed";

class SidebarStore {
  collapsed = $state(false);

  constructor() {
    try {
      if (typeof localStorage !== "undefined") {
        this.collapsed = localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
      }
    } catch {
      /* stockage indisponible → déplié */
    }
  }

  set(value: boolean) {
    this.collapsed = value;
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, value ? "1" : "0");
    } catch {
      /* quota / indisponible : on garde l'état en mémoire */
    }
  }

  toggle() {
    this.set(!this.collapsed);
  }
}

export const sidebar = new SidebarStore();

/**
 * La réduction n'a de sens qu'en navigation interne verticale : en mode horizontal
 * la barre devient une rangée d'onglets et le réglage est ignoré.
 * À appeler dans un template / $derived : réactif.
 */
export function sidebarCollapsed(innerNavLayout: string): boolean {
  return sidebar.collapsed && innerNavLayout === "vertical";
}