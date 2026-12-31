// openReleasePage.ts — ouvre la page d'une œuvre (AniList ou TMDB) ou sa bande-annonce (YouTube) dans le navigateur par défaut (`shell:allow-open`).
import { encoder } from "#lib/stores/encoder.svelte";
import { releaseUrl, type Release } from "#lib/stores/app/releasesModel";

/** L'adresse est construite depuis l'identifiant vérifié (`parseReleases`), jamais lue dans la liste reçue. */
export const openReleasePage = (release: Pick<Release, "id">): Promise<void> => openInBrowser(releaseUrl(release), "la page de l'œuvre");

/** `id` : identifiant YouTube, vérifié à la lecture de la fiche. */
export const openTrailer = (id: string): Promise<void> => openInBrowser(`https://www.youtube.com/watch?v=${id}`, "la bande-annonce");

async function openInBrowser(url: string, what: string): Promise<void> {
  try {
    const { open } = await import("@tauri-apps/plugin-shell");
    await open(url);
  } catch (e) {
    encoder.log(`Impossible d'ouvrir ${what} : ${e}`, "warn");
  }
}
