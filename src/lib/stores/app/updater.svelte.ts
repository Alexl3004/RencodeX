// ─────────────────────────────────────────────────────────────────────────────
// updater.svelte.ts — vérification des mises à jour au démarrage.
//
// Ne télécharge ni n'installe JAMAIS rien tout seul : si une nouvelle version
// existe, on l'écrit dans le journal. L'installation se fait quand l'utilisateur le
// veut, depuis Paramètres › À propos, qui partage le même état (store `about`).
// ─────────────────────────────────────────────────────────────────────────────

import { about } from "$lib/stores/app/about.svelte";
import { encoder } from "$lib/stores/encoder.svelte";

/** Vérifie silencieusement au démarrage et signale (sans imposer) une mise à jour dans le journal. */
export async function checkForUpdateAtStartup() {
  await about.checkNow();
  if (about.status !== "available") return; // à jour ou échec : silence total

  encoder.log(
    `Mise à jour disponible : RenCodeX v${about.latestVersion}. ` +
      `Installation possible depuis Paramètres › À propos.`,
    "info",
  );
}
