<!--
  CueTools — outils des répliques, au-dessus de la liste du Studio : remplacer, masquer les répliques, nettoyer
  (indications, balises, durées, retour au fichier), style (ASS, ou aperçu du texte). Tout est annulable (Ctrl+Z).
  Sans sous-titre texte (`sync` absent), les boutons restent à leur place, grisés.
-->
<script lang="ts">
  import { Button, Field, Flyout, Switch } from "#components/base";
  import { ChevronDown, FoldVertical, Replace } from "@lucide/svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { countMatches, MIN_CUE_MS } from "#lib/subtitles/cueEdits";
  import StyleEditor from "./StyleEditor.svelte";
  import PreviewDisplay from "./PreviewDisplay.svelte";

  let { sync, mp4, query, hideCues = $bindable() }: {
    sync: SyncStore | null;
    /** Sortie en MP4 : les styles n'y sont pas gardés. */
    mp4: boolean;
    /** Texte cherché dans la liste : repris par « Remplacer ». */
    query: string;
    hideCues: boolean;
  } = $props();

  let replaceOpen = $state(false);
  let cleanOpen = $state(false);
  let find = $state("");
  let replacement = $state("");
  let caseSensitive = $state(false);
  $effect(() => { if (replaceOpen) find = query; });
  const matches = $derived(sync && replaceOpen && find ? countMatches(sync.originalTrack, find, caseSensitive) : 0);
  const count = (n: number) => `${n} réplique${n > 1 ? "s" : ""}`;
  function report(n: number) {
    notice.show(n > 0 ? `${count(n)} modifiée${n > 1 ? "s" : ""}. Ctrl+Z pour annuler.` : "Rien à modifier.");
    cleanOpen = false;
  }
</script>

<Flyout label="Remplacer dans les répliques" bind:open={replaceOpen} variant="ghost" triggerClass="ct-ico" width={320} disabled={!sync}>
  {#snippet trigger()}<Replace class="ico" aria-hidden="true" />{/snippet}
  <h3 class="ct-h">Remplacer dans les répliques</h3>
  <div class="ct-row"><span>Chercher</span><Field size="sm" aria-label="Texte à chercher" bind:value={find} /></div>
  <div class="ct-row"><span>Remplacer par</span><Field size="sm" aria-label="Texte de remplacement" bind:value={replacement} /></div>
  <div class="ct-row"><span>Respecter la casse</span><Switch checked={caseSensitive} onchange={(v) => (caseSensitive = v)} label="Respecter la casse" /></div>
  <div class="ct-foot">
    <span aria-live="polite">{find ? `${count(matches)} concernée${matches > 1 ? "s" : ""}` : ""}</span>
    <Button size="sm" variant="primary" disabled={matches === 0} onclick={() => report(sync!.replaceAll(find, replacement, caseSensitive))}>Tout remplacer</Button>
  </div>
</Flyout>
<Button size="sm" variant="ghost" class="ct-ico" aria-pressed={hideCues} aria-label="Masquer les répliques" title={hideCues ? "Montrer les répliques" : "Masquer les répliques : ne voir que chapitres et coupes"} onclick={() => (hideCues = !hideCues)}><FoldVertical class="ico" aria-hidden="true" /></Button>
<Flyout label="Nettoyer le sous-titre" bind:open={cleanOpen} variant="ghost" placement="bottom-end" width={300} disabled={!sync}>
  {#snippet trigger()}Nettoyer<ChevronDown class="ico-sm" aria-hidden="true" />{/snippet}
  <div class="ct-menu">
    <Button size="sm" variant="ghost" class="ct-item" onclick={() => report(sync!.removeSdh())}><span>Retirer les indications</span><span class="ct-sub">[musique], (rires), ♪, « NOM : »</span></Button>
    <Button size="sm" variant="ghost" class="ct-item" onclick={() => report(sync!.stripTags())}><span>Retirer les balises</span><span class="ct-sub">{"<i>, <font>, {\\an8}"}</span></Button>
    <Button size="sm" variant="ghost" class="ct-item" onclick={() => report(sync!.fixDurations())}><span>Corriger chevauchements et durées</span><span class="ct-sub">{MIN_CUE_MS / 1000} s au moins, sans empiéter</span></Button>
    <Button size="sm" variant="ghost" class="ct-item" disabled={!sync?.edited} onclick={() => { sync!.discardEdits(); cleanOpen = false; }}><span>Revenir aux répliques du fichier</span><span class="ct-sub">Oublie toutes les modifications (annulable)</span></Button>
  </div>
</Flyout>
<Flyout label="Style des sous-titres" variant="ghost" placement="bottom-end" width={380} disabled={!sync}>
  {#snippet trigger()}Style<ChevronDown class="ico-sm" aria-hidden="true" />{/snippet}
  {#if sync}
    <StyleEditor {sync} {mp4} />
    {#if !sync.styled}
      <div class="ct-preview">
        <h3 class="ct-h">Aperçu à l'écran</h3>
        <PreviewDisplay display={sync.display} onchange={(p) => sync.setDisplay(p)} />
      </div>
    {/if}
  {/if}
</Flyout>

<style>
  :global(.btn.ct-ico) { width: var(--ctl-h-sm); padding: 0; justify-content: center; }
  .ct-h { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .ct-row { display: grid; grid-template-columns: 8rem minmax(0, 1fr); align-items: center; gap: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .ct-foot { display: flex; align-items: center; justify-content: space-between; min-height: var(--ctl-h-sm); font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .ct-menu { display: flex; flex-direction: column; margin: calc(-1 * var(--sp-3)); }
  .ct-menu :global(.btn.ct-item) { height: auto; justify-content: flex-start; align-items: flex-start; flex-direction: column; gap: 0; padding: var(--sp-3) var(--sp-4); text-align: left; font-weight: 400; font-size: var(--fs-sm); }
  .ct-sub { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ct-preview { display: flex; flex-direction: column; gap: var(--sp-3); padding-top: var(--sp-4); border-top: 1px solid var(--color-border); }
</style>
