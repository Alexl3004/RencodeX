// recentTeams.svelte.ts — dernières teams utilisées (Nommage › Team ▸). Confort d'interface : stockage local du
// navigateur (comme la barre latérale), hors configuration exportée et hors préréglages. Logique : namingMenuModel.ts.

import { pushRecentTeam, sanitizeRecentTeams } from "./namingMenuModel";

export const RECENT_TEAMS_STORAGE_KEY = "rencodex.recentTeams";

function load(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_TEAMS_STORAGE_KEY);
    return raw ? sanitizeRecentTeams(JSON.parse(raw)) : [];
  } catch {
    return []; // stockage indisponible ou JSON invalide
  }
}

class RecentTeamsStore {
  list = $state<string[]>(load());

  /** Retient `team` (ignoré si vide). À appeler quand le nom est validé, pas à chaque frappe. */
  remember(team: string) {
    if (!team.trim()) return;
    this.list = pushRecentTeam(this.list, team);
    try {
      localStorage.setItem(RECENT_TEAMS_STORAGE_KEY, JSON.stringify(this.list));
    } catch {
      /* quota / indisponible : la liste reste en mémoire */
    }
  }
}

export const recentTeams = new RecentTeamsStore();
