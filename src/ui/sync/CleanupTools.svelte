<!--
  CleanupTools — nettoyage de tout le sous-titre (panneau du calage, direction Studio) : rechercher / remplacer, retrait
  des indications pour sourds et malentendants, des balises de mise en forme, correction des chevauchements et des
  durées trop courtes. Chaque action dit combien de répliques ont changé ; tout est annulable (Ctrl+Z).
  Logique : `syncStore` + #lib/subtitles/cueEdits.
-->
<script lang="ts">
  import { Button, Field, Switch } from "#components/base";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { countMatches, MIN_CUE_MS } from "#lib/subtitles/cueEdits";

  let { sync }: { sync: SyncStore } = $props();

  let find = $state("");
  let replace = $state("");
  let caseSensitive = $state(false);
  let result = $state<string | null>(null);

  const matches = $derived(find ? countMatches(sync.originalTrack, find, caseSensitive) : 0);
  const plural = (n: number) => (n > 1 ? `${n} répliques modifiées` : n === 1 ? "1 réplique modifiée" : "Rien à modifier");
  const report = (n: number) => { result = plural(n); };
</script>

<div class="ct">
  <div class="ct-block">
    <h3 class="ct-title">Rechercher et remplacer</h3>
    <Field size="sm" placeholder="Rechercher" aria-label="Texte à rechercher" bind:value={find} oninput={() => (result = null)} />
    <Field size="sm" placeholder="Remplacer par" aria-label="Texte de remplacement" bind:value={replace} />
    <div class="ct-row">
      <Switch checked={caseSensitive} onchange={(v: boolean) => (caseSensitive = v)} label="Respecter la casse" />
      <span class="ct-lbl">Respecter la casse</span>
      <span class="ct-gap"></span>
      <span class="ct-count" aria-live="polite">{find ? (matches > 1 ? `${matches} répliques` : `${matches} réplique`) : ""}</span>
      <Button size="sm" variant="secondary" disabled={!find || matches === 0} onclick={() => report(sync.replaceAll(find, replace, caseSensitive))}>Tout remplacer</Button>
    </div>
  </div>

  <div class="ct-block">
    <h3 class="ct-title">Nettoyer</h3>
    <div class="ct-actions">
      <Button size="sm" variant="secondary" onclick={() => report(sync.removeSdh())} title="Retire [musique], (rires), ♪, « NOM : »… et les répliques qui deviennent vides">Retirer les indications SDH</Button>
      <Button size="sm" variant="secondary" onclick={() => report(sync.stripTags())} title="Retire <i>, <font>, {'{\\an8}'}…">Retirer les balises</Button>
      <Button size="sm" variant="secondary" onclick={() => report(sync.fixDurations())} title={`Fin ramenée au début de la suivante en cas de chevauchement ; durée portée à ${MIN_CUE_MS / 1000} s au moins, sans empiéter`}>Corriger chevauchements et durées</Button>
    </div>
  </div>
  {#if result}<p class="ct-result" aria-live="polite">{result}{result !== "Rien à modifier" ? " · Ctrl+Z pour annuler" : ""}</p>{/if}
</div>

<style>
  .ct { display: flex; flex-direction: column; gap: var(--sp-5); }
  .ct-block { display: flex; flex-direction: column; gap: var(--sp-3); }
  .ct-block :global(input.ctl-input) { width: 100%; }
  .ct-title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .ct-row { display: flex; align-items: center; gap: var(--sp-3); }
  .ct-gap { flex: 1 1 auto; }
  .ct-lbl { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ct-count { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .ct-actions { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
  .ct-result { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
