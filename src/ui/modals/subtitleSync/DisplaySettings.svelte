<!--
  DisplaySettings — « Affichage de l'aperçu » (replié par défaut). Ne change que l'aperçu : ni les instants ni le
  texte du SRT. Rien n'est persisté : les réglages reviennent à leurs valeurs par défaut à chaque ouverture.
-->
<script lang="ts">
  import { Button, Note, Segmented, Switch } from "#components/base";
  import { ChevronDown, ChevronRight } from "@lucide/svelte";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { DISPLAY_OPTIONS } from "#lib/subtitles/syncModel";

  let { sync }: { sync: SyncStore } = $props();
  let open = $state(false);
</script>

<section class="disp" aria-label="Affichage de l'aperçu">
  <Button size="sm" variant="ghost" aria-expanded={open} onclick={() => (open = !open)}>
    {#if open}<ChevronDown class="ico" />{:else}<ChevronRight class="ico" />{/if}
    Affichage de l'aperçu
  </Button>

  {#if open}
    <div class="grid">
      <div class="g"><span class="lbl">Taille</span>
        <Segmented label="Taille du texte" compact options={DISPLAY_OPTIONS.size} value={sync.display.size} onchange={(v) => sync.setDisplay({ size: v })} /></div>
      <div class="g"><span class="lbl">Couleur</span>
        <Segmented label="Couleur du texte" compact options={DISPLAY_OPTIONS.color} value={sync.display.color} onchange={(v) => sync.setDisplay({ color: v })} /></div>
      <div class="g"><span class="lbl">Fond</span>
        <Segmented label="Fond du texte" compact options={DISPLAY_OPTIONS.background} value={sync.display.background} onchange={(v) => sync.setDisplay({ background: v })} /></div>
      <div class="g"><span class="lbl">Position</span>
        <Segmented label="Position du texte" compact options={DISPLAY_OPTIONS.position} value={sync.display.position} onchange={(v) => sync.setDisplay({ position: v })} /></div>
      <label class="g g--row"><Switch checked={sync.display.outline} label="Contour noir du texte" onchange={(v) => sync.setDisplay({ outline: v })} /> Contour noir du texte</label>
      <Note>Aperçu uniquement. Non sauvegardé.</Note>
    </div>
  {/if}
</section>

<style>
  .disp { display: flex; flex-direction: column; gap: var(--sp-2, 8px); }
  .grid { display: flex; flex-direction: column; gap: var(--sp-2, 8px); padding-left: var(--sp-3, 12px); }
  .g { display: flex; align-items: center; gap: var(--sp-3, 12px); }
  .g--row { font-size: var(--fs-sm); color: var(--color-text); gap: var(--sp-2, 8px); }
  .lbl { width: 64px; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
