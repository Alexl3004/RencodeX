<!--
  CueEdit — réplique choisie, dans la zone de réglage du Studio : début, fin, texte (aperçu en direct sur la vidéo), style
  (ASS), et ses actions. Les temps affichés sont CALÉS (ceux de la vidéo) ; le store les ramène à la piste d'origine.
-->
<script lang="ts">
  import { Button, Field, Select } from "#components/base";
  import { notice } from "#lib/stores/app/notice.svelte";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import EditPanel from "./EditPanel.svelte";
  import TimeEdit from "./TimeEdit.svelte";

  let { sync, frameMs, oncalage, onclose }: {
    sync: SyncStore;
    frameMs: number;
    /** « Caler tout ici » : décale tout le sous-titre. */
    oncalage: () => void;
    onclose: () => void;
  } = $props();

  const i = $derived(sync.selectedCueIndex ?? -1);
  const cue = $derived(sync.currentTrack.cues[i] ?? null);
  const count = $derived(sync.currentTrack.cues.length);
  const inside = $derived(!!cue && sync.currentTimeMs > cue.startMs && sync.currentTimeMs < cue.endMs);
  const styles = $derived((sync.originalTrack.ass?.styles ?? []).map((s) => ({ value: s.name, label: s.name })));
  const run = (error: string | null) => { if (error) notice.show(error); };
</script>

{#if cue}
  <EditPanel title="Réplique {i + 1} sur {count}" aside="{((cue.endMs - cue.startMs) / 1000).toFixed(1).replace('.', ',')} s" {onclose} head={styles.length ? style : undefined}>
    <div class="ep-line">
      <TimeEdit label="Début" of="de la réplique {i + 1}" ms={cue.startMs} {frameMs} onset={(v) => run(sync.setCueTimes(i, v))} onhere={() => run(sync.setCueTimes(i, sync.currentTimeMs))} />
      <span class="ep-gap"></span>
      <TimeEdit label="Fin" of="de la réplique {i + 1}" ms={cue.endMs} {frameMs} onset={(v) => run(sync.setCueTimes(i, undefined, v))} onhere={() => run(sync.setCueTimes(i, undefined, sync.currentTimeMs))} />
    </div>
    <div class="ce-text">
      <Field multiline rows={2} class="cue-text" aria-label="Texte de la réplique" placeholder="Texte de la réplique" value={sync.originalTrack.cues[i]?.text ?? ""}
        oninput={(e) => run(sync.editCueText(i, e.currentTarget.value))}
        onkeydown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); } }} />
    </div>
    {#snippet foot()}
      <Button size="sm" variant="secondary" title="Décale tout le sous-titre pour que cette réplique commence à l'image affichée" onclick={oncalage}>Caler tout ici</Button>
      <Button size="sm" variant="ghost" disabled={!inside} title={inside ? "Couper la réplique à l'image affichée" : "L'image affichée est hors de la réplique"} onclick={() => run(sync.splitSelectedAtPlayhead())}>Couper</Button>
      <Button size="sm" variant="ghost" disabled={i === count - 1} title="Réunir avec la réplique suivante" onclick={() => run(sync.mergeSelectedWithNext())}>Fusionner</Button>
      <span class="ep-gap"></span>
      <Button size="sm" variant="danger" class="btn-ghost" title="Supprimer la réplique (Suppr)" onclick={() => run(sync.deleteSelected())}>Supprimer</Button>
    {/snippet}
  </EditPanel>
{/if}

{#snippet style()}
  <Select size="sm" class="ce-style" aria-label="Style de la réplique" title="Style de la réplique" value={cue?.ass?.style ?? "Default"} options={styles} onchange={(v) => run(sync.setCueStyle(i, v))} />
{/snippet}

<style>
  .ce-text { flex: 1 1 0; min-height: 0; display: flex; }
  .ce-text :global(textarea.cue-text) { height: 100%; min-height: 0; resize: none; padding: var(--sp-2) var(--sp-4); font-size: var(--fs-sm); line-height: 1.3; }
  :global(.ep .select.ce-style) { flex: 0 1 auto; max-width: 9rem; }
</style>
