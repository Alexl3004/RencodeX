// noGainSessions.svelte.ts — préférence « masquer les sessions sans gain » (copies, remux : taille inchangée), partagée
// par Statistiques › Historique des encodages et le panneau « Dernières sessions » du tableau de bord. Retenue d'un
// lancement à l'autre dans le stockage local (simple confort d'affichage : sans stockage, gardée en mémoire).

const HIDE_KEY = "rencodex.stats.hideNoGain";

let hidden = $state((() => { try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; } })());

export const noGainSessions = {
  get hidden() { return hidden; },
  setHidden(on: boolean) {
    hidden = on;
    try { localStorage.setItem(HIDE_KEY, on ? "1" : "0"); } catch { /* stockage indisponible : réglage gardé en mémoire */ }
  },
};
