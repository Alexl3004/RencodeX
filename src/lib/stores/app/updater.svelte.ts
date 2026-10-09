// ─────────────────────────────────────────────────────────────────────────────
// updater.svelte.ts — vérification des mises à jour au démarrage.
//
// Ne télécharge ni n'installe JAMAIS rien tout seul : si une nouvelle version
// existe, on affiche une notification persistante avec un bouton « Installer ».
// L'utilisateur peut la fermer (« plus tard ») et installer quand il veut depuis
// Paramètres › À propos, qui partage le même état (store `about`).
// ─────────────────────────────────────────────────────────────────────────────

import { about } from "$lib/stores/app/about.svelte";
import { encoder } from "$lib/stores/encoder.svelte";
import { toasts } from "$lib/stores/app/toasts.svelte";

/** Vérifie silencieusement au démarrage et propose (sans imposer) l'installation. */
export async function checkForUpdateAtStartup() {
  await about.checkNow();
  if (about.status !== "available") return; // à jour ou échec : silence total

  toasts.info(
    `RenCodeX v${about.latestVersion} est disponible. ` +
      `Vous pouvez aussi l'installer plus tard depuis Paramètres › À propos.`,
    {
      title: "Mise à jour disponible",
      duration: 0, // reste affichée jusqu'à ce que l'utilisateur choisisse
      action: {
        label: "Installer et redémarrer",
        onClick: () => {
          // L'installation redémarre l'app : on refuse pendant un encodage.
          if (encoder.encoding) {
            toasts.warn(
              "Un encodage est en cours. Installez la mise à jour après, depuis Paramètres › À propos.",
            );
            return;
          }
          about.install();
        },
      },
    },
  );
}
