<!-- SettingsOpenSubtitlesWindow.svelte — Paramètres › OpenSubtitles : UNE section, sans coquille de navigation.
     Pied toujours affiché : état de l'enregistrement, « Annuler » et « Enregistrer ». Garde de fermeture : modifications non enregistrées → confirmation. -->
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

  // Toujours affichée, boutons inactifs quand il n'y a rien à enregistrer : modifier un réglage ne déplace rien.
  let failed = $state(false);
  const note = $derived(!os.isDirty ? "Tout est enregistré" : failed ? "Non enregistré : le détail est dans le journal" : "Modifications non enregistrées");
  async function save() { failed = !(await os.save()); }
  function discard() { failed = false; os.discard(); }

  onMount(() => {
    windows.registerGuard("settings-opensubtitles", canLeave);
    return () => windows.unregisterGuard("settings-opensubtitles", canLeave);
  });
</script>

<WindowBody dense steady>
  <OpenSubtitlesTab />
  {#snippet footer()}
    <div class="save">
      <span class={["save-note", failed && os.isDirty && "save-note--error"]} role="status">{note}</span>
      <Button variant="ghost" disabled={!os.isDirty || os.saving} onclick={discard}>Annuler</Button>
      <Button variant="primary" busy={os.saving} disabled={!os.isDirty} onclick={save}>Enregistrer</Button>
    </div>
  {/snippet}
</WindowBody>

<style>
  .save { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: var(--sp-4); }
  .save-note { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-subtext); }
  .save-note--error { color: var(--color-danger); }
</style>
