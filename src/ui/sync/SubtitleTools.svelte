<!--
  SubtitleTools — méthodes de calage d'un sous-titre texte (panneau du calage, direction Studio) :
    · Sur une réplique : la réplique sélectionnée est placée à l'image affichée (décalage seul) ; « avant → après » ;
    · Deux points : deux répliques ramenées à deux instants (décalage + échelle) ;
    · Cadence : correction 25 ↔ 23,976 i/s… (échelle).
  Mêmes calculs que l'ancien panneau (`SyncStore` : syncOnSelectedCue, applyTwoPointSync, applyFpsPreset, reset).
  `onapplied` : appelé après chaque méthode réussie (la vue recopie le décalage dans son brouillon).
  `scaleNote` : explication affichée sous les méthodes à échelle (ex. piste interne → conversion en externe calé).
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { Button, Field, Note, Select } from "#components/base";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { FPS_PRESETS, formatTimestamp, parseTimeInput, type TwoPointDraft } from "#lib/subtitles/syncModel";

  let { sync, onapplied, scaleNote }: { sync: SyncStore; onapplied?: () => void; scaleNote?: Snippet } = $props();

  let message = $state<string | null>(null);
  let p1 = $state<TwoPointDraft>({ cueIndex: null, time: "" });
  let p2 = $state<TwoPointDraft>({ cueIndex: null, time: "" });

  const ts = (ms: number) => formatTimestamp(ms).replace(",", ".");
  function run(err: string | null) {
    message = err;
    if (!err) onapplied?.();
  }
  const cueLabel = (i: number | null) => {
    const c = i !== null ? sync.originalTrack.cues[i] : undefined;
    return c ? `n° ${c.index} · ${ts(c.startMs)}` : "Aucune réplique";
  };
  const ba = $derived(sync.beforeAfter);
  const setPoint = (n: 1 | 2, patch: Partial<TwoPointDraft>) => { if (n === 1) p1 = { ...p1, ...patch }; else p2 = { ...p2, ...patch }; };
  const fpsOptions = [{ value: "", label: "Aucune correction" }, ...FPS_PRESETS.map((p) => ({ value: p.id as string, label: `${p.label} i/s` }))];

  function pickFps(id: string | null) {
    if (!id) { run(sync.setScale(1)); return; }
    const p = FPS_PRESETS.find((x) => x.id === id);
    if (p) run(sync.applyFpsPreset(p.from, p.to, p.id));
  }
</script>

<div class="st">
  <div class="st-block">
    <h3 class="st-title">Sur une réplique</h3>
    <p class="st-help">Sélectionnez une réplique (liste, ou clic sur la frise), placez l'image où elle doit commencer, puis calez.</p>
    <Button size="sm" variant="primary" disabled={sync.selectedCueIndex === null} title="Place la réplique sélectionnée à l'image affichée" onclick={() => run(sync.syncOnSelectedCue())}>Caler la réplique ici</Button>
    <dl class="st-ba" aria-live="polite">
      <div><dt>Avant</dt><dd>{ba ? `${ts(ba.beforeStart)} → ${ts(ba.beforeEnd)}` : "—"}</dd></div>
      <div><dt>Après</dt><dd class="st-after">{ba ? `${ts(ba.afterStart)} → ${ts(ba.afterEnd)}` : "—"}</dd></div>
    </dl>
  </div>

  <div class="st-block">
    <h3 class="st-title">Deux points</h3>
    <p class="st-help">Pour un sous-titre qui dérive (bon au début, décalé à la fin) : deux répliques éloignées, chacune à son instant.</p>
    {#each [{ n: 1 as const, p: p1 }, { n: 2 as const, p: p2 }] as it (it.n)}
      <div class="st-pt">
        <div class="st-pt-head"><span class="st-pt-n">Point {it.n}</span><span class="st-pt-cue">{cueLabel(it.p.cueIndex)}</span></div>
        <div class="st-pt-row">
          <Button size="sm" variant="secondary" disabled={sync.selectedCueIndex === null} title="Prendre la réplique sélectionnée" onclick={() => setPoint(it.n, { cueIndex: sync.selectedCueIndex })}>Réplique</Button>
          <Field mono size="sm" placeholder="HH:MM:SS.mmm" aria-label={`Instant vidéo du point ${it.n}`}
            value={it.p.time}
            invalid={it.p.time !== "" && parseTimeInput(it.p.time) === null}
            oninput={(e) => setPoint(it.n, { time: e.currentTarget.value })} />
          <Button size="sm" variant="ghost" title="Prendre la position de lecture" onclick={() => setPoint(it.n, { time: ts(sync.currentTimeMs) })}>Ici</Button>
        </div>
      </div>
    {/each}
    <Button size="sm" variant="secondary" onclick={() => run(sync.applyTwoPointSync(p1, p2))}>Calculer et appliquer</Button>
  </div>

  <div class="st-block">
    <h3 class="st-title">Cadence</h3>
    <Select size="sm" aria-label="Correction de cadence" value={sync.fpsPreset ?? ""} options={fpsOptions} onchange={pickFps} />
  </div>

  <div class="st-foot">
    <span class="st-scale">Échelle <span class="mono">{sync.scale.toFixed(5)}</span></span>
    <Button size="sm" variant="ghost" disabled={!sync.dirty} onclick={() => { sync.reset(); run(null); }}>Réinitialiser</Button>
  </div>
  {#if scaleNote && sync.scale !== 1}{@render scaleNote()}{/if}
  {#if message}<Note tone="warn">{message}</Note>{/if}
</div>

<style>
  .st { display: flex; flex-direction: column; gap: var(--sp-5); }
  .st-block { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-3); }
  .st-title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .st-help { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .st-ba { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--sp-1) var(--sp-4); margin: 0; width: 100%; }
  .st-ba > div { display: contents; }
  .st-ba dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .st-ba dd { margin: 0; font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .st-ba .st-after { color: var(--color-text); }
  .st-pt { display: flex; flex-direction: column; gap: var(--sp-2); width: 100%; }
  .st-pt-head { display: flex; align-items: baseline; gap: var(--sp-3); }
  .st-pt-n { font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .st-pt-cue { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-text); }
  .st-pt-row { display: flex; align-items: center; gap: var(--sp-2); width: 100%; }
  .st-pt-row :global(input.ctl-input) { flex: 1 1 0; min-width: 0; }
  .st-foot { display: flex; align-items: center; gap: var(--sp-4); }
  .st-scale { font-size: var(--fs-xs); color: var(--color-subtext); }
  .mono { font-family: var(--font-mono); color: var(--color-text); font-variant-numeric: tabular-nums; }
  .st-foot :global(.btn) { margin-left: auto; }
</style>
