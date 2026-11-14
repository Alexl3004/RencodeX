<!-- SettingsOpenSubtitlesWindow.svelte — Paramètres › OpenSubtitles : UNE section, sans coquille de navigation.
     Pied de fenêtre : « Enregistrer » (primaire, à droite) et « Supprimer les identifiants » ; pas de « Annuler »
     (cohérent avec les autres fenêtres Paramètres). Garde de fermeture : modifications non enregistrées → confirmation. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { ask } from "@tauri-apps/plugin-dialog";
  import WindowBody from "./WindowBody.svelte";
  import OpenSubtitlesTab from "#components/setting/OpenSubtitlesTab.svelte";
  import { Button } from "#components/base";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { openSubtitlesSettings as os } from "#lib/stores/prefs/opensubtitlesSettings.svelte";

  /** `true` = on peut quitter (rien à perdre, ou confirmé). Même garde pour ×, Échap, menus et palette. */
  const canLeave = (): Promise<boolean> =>
    os.requestClose(() =>
      ask("Des modifications OpenSubtitles ne sont pas enregistrées. Quitter quand même ?", {
        title: "Modifications non enregistrées",
        kind: "warning",
        okLabel: "Quitter",
        cancelLabel: "Rester",
      }),
    );

  async function clearCredentials() {
    const ok = await ask("Supprimer la clé API, l'identifiant et le mot de passe OpenSubtitles enregistrés ?", {
      title: "Supprimer les identifiants",
      kind: "warning",
      okLabel: "Supprimer",
      cancelLabel: "Annuler",
    });
    if (ok) await os.clearCredentials();
  }

  onMount(() => {
    windows.registerGuard("settings-opensubtitles", canLeave);
    return () => windows.unregisterGuard("settings-opensubtitles", canLeave);
  });
</script>

<WindowBody dense fit>
  <OpenSubtitlesTab />
  {#snippet footer()}
    <div class="os-footer">
      <Button variant="secondary" disabled={os.saving || (!os.hasApiKey && !os.hasPassword && os.saved.username === "")} onclick={clearCredentials}>Supprimer les identifiants</Button>
      <Button variant="primary" disabled={!os.isDirty || os.saving} onclick={() => os.save()}>{os.saving ? "Enregistrement…" : "Enregistrer"}</Button>
    </div>
  {/snippet}
</WindowBody>

<style>
  .os-footer { display: flex; gap: var(--sp-2, 8px); align-items: center; }
</style>
