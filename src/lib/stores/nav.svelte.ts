// ─────────────────────────────────────────────────────────────────────────────
// nav.svelte.ts — mémorise le sous-onglet actif de chaque page.
//
// Les pages (Renommage, Encodage, Stats, Paramètres) sont démontées quand on
// change d'onglet principal ({#if activeTab === ...}). Leur état local était donc
// réinitialisé à chaque retour. Ce store vit hors des composants : il survit
// au démontage et permet de retrouver le dernier sous-onglet ouvert.
//
// Il est aussi persisté dans localStorage (voir navModel.ts) : les sous-onglets
// sont restaurés au lancement suivant. +page.svelte appelle saveNavMemory()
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