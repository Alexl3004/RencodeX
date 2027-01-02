<!-- ServiceSave.svelte — barre du bas des pages à enregistrement explicite (OpenSubtitles, Bot Discord). Toujours affichée,
     boutons inactifs quand il n'y a rien à enregistrer : modifier un réglage ne déplace rien. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { Button } from "#components/base";

  let { note, failed = false, dirty, busy = false, locked = false, ondiscard, onsave, extra }: {
    /** État de l'enregistrement, en clair. */
    note: string;
    failed?: boolean;
    dirty: boolean;
    busy?: boolean;
    /** Rien n'est encore chargé. */
    locked?: boolean;
    ondiscard: () => void;
    onsave: () => void;
    /** Bouton entre « Annuler » et « Enregistrer ». */
    extra?: Snippet;
  } = $props();
</script>

<div class="sve">
  <span class={["sve-note", failed && "sve-note--error"]} role="status" title={note}>{note}</span>
  <Button variant="ghost" disabled={locked || !dirty || busy} onclick={ondiscard}>Annuler</Button>
  {@render extra?.()}
  <Button variant="primary" {busy} disabled={locked || !dirty} onclick={onsave}>Enregistrer</Button>
</div>

<style>
  .sve { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: var(--sp-4); }
  .sve-note { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-subtext); }
  .sve-note--error { color: var(--color-danger); }
</style>
