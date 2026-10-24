// ─────────────────────────────────────────────────────────────────────────────
// nav.svelte.ts — mémorise la vue Discord et la période des Statistiques.
//
// Une fenêtre d'outil est démontée à sa fermeture : son état local est perdu. Ce store vit hors des composants et
// retient ce qui doit survivre : la vue Discord (Connexion / Notifications) et la période des Statistiques.
//
// Il est aussi persisté dans localStorage (voir navModel.ts) : restauré au lancement suivant. +page.svelte appelle saveNavMemory()
// depuis un $effect à chaque changement.
// ─────────────────────────────────────────────────────────────────────────────

import { NAV_KEY, restoreNav } from "./navModel";

function readSaved(): string | null {
  try { return localStorage.getItem(NAV_KEY); } catch { return null; }
}

export const navMemory = $state(restoreNav(readSaved()));

/** Écrit l'état courant. Lit toutes les clés : à appeler dans un $effect pour suivre les changements. */
export function saveNavMemory(): void {
  try { localStorage.setItem(NAV_KEY, JSON.stringify($state.snapshot(navMemory))); } catch { /* ignoré */ }
}