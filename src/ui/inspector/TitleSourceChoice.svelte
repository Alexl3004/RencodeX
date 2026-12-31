<!--
  TitleSourceChoice — « Titre utilisé » de l'onglet Sortie : trois choix avec le titre que chacun donnerait, et l'identifiant TMDB.
  Réglages GLOBAUX (les mêmes que Nommage), dits comme tels.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { idSample, titleChoices } from "#lib/inspector/outputView";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import type { AppFile } from "#lib/stores/types";
  import ConfigSection from "./ConfigSection.svelte";

  let { files }: { files: readonly AppFile[] } = $props();

  const uid = $props.id();
  const active = $derived(detectionSettings.active);
  const choices = $derived(titleChoices(files, active));
</script>

<ConfigSection title="Titre utilisé" flush>
  <div role="radiogroup" aria-label="Titre utilisé">
    {#each choices as c (c.value)}
      <label class="ts">
        <input type="radio" name="{uid}-title" checked={encoder.titleSource === c.value} onchange={() => encoder.setTitleSource(c.value)} />
        <span class="ts-l">{c.label}<span class="ts-r">{c.result}</span></span>
      </label>
    {/each}
  </div>
  <label class="ts">
    <input type="checkbox" checked={encoder.tmdbIdInName} onchange={(e) => encoder.setTmdbIdInName(e.currentTarget.checked)} />
    <span class="ts-l">Ajouter l'identifiant TMDB au nom<span class="ts-r">{idSample(files, encoder.titleSource)}</span></span>
  </label>
  <p class="ts-note">Ces deux choix valent pour tous les fichiers de la file.</p>
  {#if encoder.titleSource !== "file" && !active}
    <div class="ts-act"><Button size="sm" variant="secondary" onclick={() => void windows.open({ id: "settings-detection" })}>Activer la détection…</Button></div>
  {/if}
</ConfigSection>

<style>
  .ts { display: grid; grid-template-columns: 16px minmax(0, 1fr); gap: 0 var(--sp-5); padding: var(--sp-2) var(--sp-6); }
  .ts:hover { background: var(--hover-veil); }
  .ts input { width: 16px; height: 16px; margin: 2px 0 0; accent-color: var(--color-accent-fill); }
  .ts-l { min-width: 0; font-size: var(--fs-sm); line-height: 1.5; color: var(--color-text); }
  .ts-r { display: block; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); overflow-wrap: anywhere; }
  .ts-note { margin: 0; padding: var(--sp-2) var(--sp-6); font-size: var(--fs-xs); color: var(--color-subtext); }
  .ts-act { padding: var(--sp-2) var(--sp-6); }
</style>
