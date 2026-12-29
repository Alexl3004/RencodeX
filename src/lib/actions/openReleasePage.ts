// openReleasePage.ts — ouvre la page d'une œuvre (AniList ou TMDB) dans le navigateur par défaut (`shell:allow-open`).
import { encoder } from "#lib/stores/encoder.svelte";
import { releaseUrl, type Release } from "#lib/stores/app/releasesModel";

/** L'adresse est construite depuis l'identifiant vérifié (`parseReleases`), jamais lue dans la liste reçue. */
export async function openReleasePage(release: Pick<Release, "id">): Promise<void> {
  try {
    const { open } = await import("@tauri-apps/plugin-shell");
    await open(releaseUrl(release));
  } catch (e) {
    encoder.log(`Impossible d'ouvrir la page de l'œuvre : ${e}`, "warn");
  }
}
