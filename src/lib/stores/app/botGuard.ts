// botGuard.ts — garde « modifications du bot Discord non sauvegardées » (Paramètres › Discord › Connexion).
// Pur (aucune dépendance Svelte / Tauri) : la confirmation est injectée, donc testable seul.
// Utilisée par Settings.svelte pour le changement d'onglet / de sous-onglet ET, via la garde de fenêtre
// (windows.registerGuard), pour ×, Échap, menus, palette et raccourcis qui fermeraient ou remonteraient la page.

export interface BotGuardState {
  /** Des champs du bot (token, salons…) ont été modifiés et pas enregistrés. */
  dirty: boolean;
  /** Onglet de Paramètres affiché. */
  tab: string;
  /** Sous-onglet Discord affiché. */
  sub: string;
}

/** Seul Discord › Connexion porte des champs à perdre (BotTab se démonte quand on le quitte). */
export function needsBotConfirm(s: BotGuardState): boolean {
  return s.dirty && s.tab === "discord" && s.sub === "bot";
}

/** `true` = on peut quitter (rien à perdre, ou `confirm()` a répondu oui). `confirm` n'est appelée que si nécessaire. */
export async function canLeaveBot(s: BotGuardState, confirm: () => Promise<boolean>): Promise<boolean> {
  return !needsBotConfirm(s) || (await confirm());
}

/** Valeur retenue après une demande de changement : `next` si autorisé, sinon `current` (rien ne bouge). */
export async function switchGuarded<T>(current: T, next: T, canLeave: () => Promise<boolean>): Promise<T> {
  if (next === current) return current;
  return (await canLeave()) ? next : current;
}
