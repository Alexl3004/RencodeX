// openDiscordPage.ts — ouvre le portail développeur de Discord ou la page d'invitation du bot dans le navigateur par défaut (`shell:allow-open`).
import { encoder } from "#lib/stores/encoder.svelte";

export async function openDiscordPage(url: string): Promise<void> {
  try {
    const { open } = await import("@tauri-apps/plugin-shell");
    await open(url);
  } catch (e) {
    encoder.log(`Impossible d'ouvrir la page Discord : ${e}`, "warn");
  }
}
