<!--
  CueEditor — édition de la réplique sélectionnée (panneau du calage, direction Studio) : texte sur plusieurs lignes
  (aperçu en direct sur la vidéo), début et fin (champs, ou « Ici » = position de lecture), et actions : nouvelle
  réplique à la position, couper à la position, fusionner avec la suivante, supprimer. Annuler / rétablir.
  Les temps affichés et saisis sont CALÉS (ceux de la vidéo) ; le store les ramène à la piste d'origine, sur laquelle
  le décalage et l'échelle s'appliquent ensuite. Logique : `syncStore` + #lib/subtitles/cueEdits.
-->
<script lang="ts">
  import { Button, Field, Note, Select } from "#components/base";
  import { Merge, Plus, Redo2, Scissors, Trash2, Undo2, X } from "@lucide/svelte";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { formatTimestamp, parseTimeInput } from "#lib/subtitles/syncModel";

  let { sync, inline = false, onclose }: {
    sync: SyncStore;
    /** Ouvert sous sa ligne dans la liste (CueList) : ni en-tête, ni « Nouvelle ici », ni aide ; un bouton Fermer. */
    inline?: boolean;
    onclose?: () => void;
  } = $props();

  const i = $derived(sync.selectedCueIndex);
  const cue = $derived(i !== null ? (sync.currentTrack.cues[i] ?? null) : null);
  const text = $derived(i !== null ? (sync.originalTrack.cues[i]?.text ?? "") : "");
  const count = $derived(sync.currentTrack.cues.length);
  const styleOptions = $derived((sync.originalTrack.ass?.styles ?? []).map((s) => ({ value: s.name, label: s.name })));
  const ts = (ms: number) => formatTimestamp(ms).replace(",", ".");
  const secs = (ms: number) => `${(ms / 1000).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s`;

  let message = $state<string | null>(null);
  const run = (fn: () => string | null) => { message = fn(); };

  // Brouillons des champs de temps : remis à jour quand la réplique (ou ses temps) change.
  let startDraft = $state("");
  let endDraft = $state("");
  $effect(() => {
    startDraft = cue ? ts(cue.startMs) : "";
    endDraft = cue ? ts(cue.endMs) : "";
  });

  function commitTime(side: "start" | "end") {
    if (i === null || !cue) return;
    const draft = side === "start" ? startDraft : endDraft;
    const ms = parseTimeInput(draft);
    if (ms === null) {
      message = "Temps invalide : attendu par exemple 00:01:23.450.";
      if (side === "start") startDraft = ts(cue.startMs);
      else endDraft = ts(cue.endMs);
      return;
    }
    if (ms === (side === "start" ? cue.startMs : cue.endMs)) return;
    run(() => (side === "start" ? sync.setCueTimes(i, ms, undefined) : sync.setCueTimes(i, undefined, ms)));
  }
  function timeKey(e: KeyboardEvent, side: "start" | "end") {
    if (e.key === "Enter") { e.preventDefault(); commitTime(side); }
    else if (e.key === "Escape" && cue) {
      e.preventDefault();
      if (side === "start") startDraft = ts(cue.startMs);
      else endDraft = ts(cue.endMs);
    }
  }
  const here = (side: "start" | "end") => {
    if (i === null) return;
    const at = sync.currentTimeMs;
    run(() => (side === "start" ? sync.setCueTimes(i, at, undefined) : sync.setCueTimes(i, undefined, at)));
  };
</script>

<div class="ce" class:ce--inline={inline}>
  {#if !inline}
  <div class="ce-head">
    <span class="ce-title">{cue && i !== null ? `Réplique ${i + 1} / ${count}` : "Aucune réplique sélectionnée"}</span>
    <span class="ce-gap"></span>
    <Button size="sm" variant="ghost" aria-label="Annuler la modification" title="Annuler (Ctrl+Z)" disabled={!sync.canUndo} onclick={() => { sync.undo(); message = null; }}><Undo2 class="ico" aria-hidden="true" /></Button>
    <Button size="sm" variant="ghost" aria-label="Rétablir la modification" title="Rétablir (Ctrl+Y)" disabled={!sync.canRedo} onclick={() => { sync.redo(); message = null; }}><Redo2 class="ico" aria-hidden="true" /></Button>
  </div>
  {/if}

  {#if cue && i !== null}
    <Field
      multiline
      rows={3}
      value={text}
      aria-label="Texte de la réplique"
      placeholder="Texte de la réplique"
      oninput={(e) => run(() => sync.editCueText(i, e.currentTarget.value))}
    />
    {#if sync.styled}
      <div class="ce-style">
        <span class="ce-lbl">Style</span>
        <Select size="sm" aria-label="Style de la réplique" value={cue.ass?.style ?? "Default"} options={styleOptions} onchange={(v) => run(() => sync.setCueStyle(i, v))} />
      </div>
    {/if}
    <div class="ce-times">
      <span class="ce-lbl">Début</span>
      <Field size="sm" mono aria-label="Début de la réplique" bind:value={startDraft} onblur={() => commitTime("start")} onkeydown={(e) => timeKey(e, "start")} />
      <Button size="sm" variant="ghost" title="Début à la position de lecture" onclick={() => here("start")}>Ici</Button>
      <span class="ce-lbl">Fin</span>
      <Field size="sm" mono aria-label="Fin de la réplique" bind:value={endDraft} onblur={() => commitTime("end")} onkeydown={(e) => timeKey(e, "end")} />
      <Button size="sm" variant="ghost" title="Fin à la position de lecture" onclick={() => here("end")}>Ici</Button>
    </div>
    <p class="ce-dur">Durée {secs(cue.endMs - cue.startMs)}</p>
  {:else}
    <p class="ce-empty">Sélectionnez une réplique dans la liste ou sur la frise pour la modifier.</p>
  {/if}

  <div class="ce-actions">
    {#if !inline}<Button size="sm" variant="secondary" onclick={() => run(() => sync.insertCueAtPlayhead())} title="Nouvelle réplique de 2 s à la position de lecture"><Plus class="ico" aria-hidden="true" />Nouvelle ici</Button>{/if}
    <Button size="sm" variant="secondary" disabled={!cue} onclick={() => run(() => sync.splitSelectedAtPlayhead())} title="Couper la réplique à la position de lecture"><Scissors class="ico" aria-hidden="true" />Couper ici</Button>
    <Button size="sm" variant="secondary" disabled={!cue || i === count - 1} onclick={() => run(() => sync.mergeSelectedWithNext())} title="Réunir avec la réplique suivante"><Merge class="ico" aria-hidden="true" />Fusionner</Button>
    <Button size="sm" variant="ghost" disabled={!cue} onclick={() => run(() => sync.deleteSelected())} title="Supprimer la réplique"><Trash2 class="ico" aria-hidden="true" />Supprimer</Button>
    {#if inline && onclose}<span class="ce-gap"></span><Button size="sm" variant="ghost" aria-label="Fermer l'édition" title="Fermer (Échap)" onclick={onclose}><X class="ico" aria-hidden="true" /></Button>{/if}
  </div>

  {#if message}<Note tone="warn">{message}</Note>{/if}
  {#if sync.edited && !inline}
    <div class="ce-edited">
      <span>Répliques modifiées.</span>
      <Button size="sm" variant="ghost" onclick={() => { sync.discardEdits(); message = null; }} title="Revenir aux répliques du fichier (annulable)">Revenir au fichier</Button>
    </div>
  {/if}
  {#if !inline}<p class="ce-help">Les modifications portent sur les répliques ; le décalage et l'échelle s'appliquent par-dessus. Bords de la réplique sélectionnée : à tirer sur la frise.</p>{/if}
</div>

<style>
  .ce { display: flex; flex-direction: column; gap: var(--sp-3); }
  .ce--inline { padding: var(--sp-3) var(--sp-4) var(--sp-4); background: var(--color-layer-1); border-bottom: 1px solid var(--color-border); box-shadow: var(--sh-row-bar-strong); }
  .ce-head { display: flex; align-items: center; gap: var(--sp-2); }
  .ce-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .ce-gap { flex: 1 1 auto; }
  .ce-times { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--sp-2) var(--sp-3); }
  .ce-times :global(input.ctl-input) { width: 100%; min-width: 0; }
  .ce-style { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--sp-3); }
  .ce-lbl { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ce-dur, .ce-empty, .ce-help { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .ce-help { color: var(--color-subtext2); }
  .ce-actions { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
  .ce-actions :global(.btn) { gap: var(--sp-2); }
  .ce-edited { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-warning); }
</style>
