<!--
  SubtitleMethods — méthodes de calage d'un sous-titre texte, sur une ligne de la barre de calage (DelayBar) :
    · « Caler la réplique ici » : la réplique sélectionnée commence à l'image affichée (décalage seul) ;
    · « Deux points » (volet) : deux répliques ramenées à deux instants (décalage + échelle), pour un sous-titre qui dérive ;
    · Cadence : correction 25 ↔ 23,976 i/s… (échelle) ; échelle affichée et « Réinitialiser » quand elle n'est pas 1.
  Calculs du store (`SyncStore` : syncOnSelectedCue, applyTwoPointSync, applyFpsPreset, reset).
  `onapplied` : appelé après chaque méthode réussie. `scaleNote` : explication affichée quand une échelle est active.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { Button, Field, Flyout, Note, Select } from "#components/base";
  import { ChevronDown, Crosshair } from "@lucide/svelte";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { FPS_PRESETS, formatTimestamp, parseTimeInput, type TwoPointDraft } from "#lib/subtitles/syncModel";

  let { sync, onapplied, scaleNote }: { sync: SyncStore; onapplied?: () => void; scaleNote?: Snippet } = $props();

  let message = $state<string | null>(null);
  let twoOpen = $state(false);
  let p1 = $state<TwoPointDraft>({ cueIndex: null, time: "" });
  let p2 = $state<TwoPointDraft>({ cueIndex: null, time: "" });

  const ts = (ms: number) => formatTimestamp(ms).replace(",", ".");
  function run(err: string | null): boolean {
    message = err;
    if (!err) onapplied?.();
    return !err;
  }
  const cueLabel = (i: number | null) => {
    const c = i !== null ? sync.originalTrack.cues[i] : undefined;
    return c ? `n° ${c.index} · ${ts(c.startMs)}` : "Aucune réplique";
  };
  const ba = $derived(sync.beforeAfter);
  const setPoint = (n: 1 | 2, patch: Partial<TwoPointDraft>) => { if (n === 1) p1 = { ...p1, ...patch }; else p2 = { ...p2, ...patch }; };
  const fpsOptions = [{ value: "", label: "Cadence d'origine" }, ...FPS_PRESETS.map((p) => ({ value: p.id as string, label: `${p.label} i/s` }))];

  function pickFps(id: string | null) {
    if (!id) { run(sync.setScale(1)); return; }
    const p = FPS_PRESETS.find((x) => x.id === id);
    if (p) run(sync.applyFpsPreset(p.from, p.to, p.id));
  }
</script>

<Button
  size="sm"
  variant="secondary"
  disabled={sync.selectedCueIndex === null}
  title={sync.selectedCueIndex === null ? "Sélectionnez d'abord une réplique (liste ou frise)" : "La réplique sélectionnée commence à l'image affichée"}
  onclick={() => run(sync.syncOnSelectedCue())}
><Crosshair class="ico" aria-hidden="true" />Caler la réplique ici</Button>
{#if ba}
  <span class="sm-ba" aria-live="polite" title="Réplique sélectionnée : avant → après calage">{ts(ba.beforeStart)} → <span class="sm-after">{ts(ba.afterStart)}</span></span>
{/if}

<Flyout label="Calage sur deux points" bind:open={twoOpen} variant="ghost" width={340}>
  {#snippet trigger()}Deux points<ChevronDown class="ico" aria-hidden="true" />{/snippet}
  <p class="sm-help">Pour un sous-titre qui dérive (bon au début, décalé à la fin) : deux répliques éloignées, chacune ramenée à son instant.</p>
  {#each [{ n: 1 as const, p: p1 }, { n: 2 as const, p: p2 }] as it (it.n)}
    <div class="sm-pt">
      <div class="sm-pt-head"><span class="sm-pt-n">Point {it.n}</span><span class="sm-pt-cue">{cueLabel(it.p.cueIndex)}</span></div>
      <div class="sm-pt-row">
        <Button size="sm" variant="secondary" disabled={sync.selectedCueIndex === null} title="Prendre la réplique sélectionnée" onclick={() => setPoint(it.n, { cueIndex: sync.selectedCueIndex })}>Réplique</Button>
        <Field mono size="sm" placeholder="HH:MM:SS.mmm" aria-label={`Instant vidéo du point ${it.n}`}
          value={it.p.time}
          invalid={it.p.time !== "" && parseTimeInput(it.p.time) === null}
          oninput={(e) => setPoint(it.n, { time: e.currentTarget.value })} />
        <Button size="sm" variant="ghost" title="Prendre la position de lecture" onclick={() => setPoint(it.n, { time: ts(sync.currentTimeMs) })}>Ici</Button>
      </div>
    </div>
  {/each}
  <Button size="sm" variant="primary" onclick={() => { if (run(sync.applyTwoPointSync(p1, p2))) twoOpen = false; }}>Calculer et appliquer</Button>
  {#if message && twoOpen}<Note tone="warn">{message}</Note>{/if}
</Flyout>

<Select size="sm" class="sm-fps" aria-label="Correction de cadence" value={sync.fpsPreset ?? ""} options={fpsOptions} onchange={pickFps} />

{#if sync.scale !== 1}
  <span class="sm-scale" title="Échelle appliquée aux temps">Échelle <span class="mono">{sync.scale.toFixed(5)}</span></span>
  <Button size="sm" variant="ghost" onclick={() => { sync.setScale(1); run(null); }}>Retirer l'échelle</Button>
{/if}

{#if scaleNote && sync.scale !== 1}<div class="sm-note">{@render scaleNote()}</div>{/if}
{#if message && !twoOpen}<div class="sm-note"><Note tone="warn">{message}</Note></div>{/if}

<style>
  .sm-ba { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .sm-after { color: var(--color-text); }
  :global(.sm-fps) { width: 13rem; }
  .sm-scale { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  .mono { font-family: var(--font-mono); color: var(--color-text); font-variant-numeric: tabular-nums; }
  .sm-note { flex: 1 1 100%; }
  .sm-help { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .sm-pt { display: flex; flex-direction: column; gap: var(--sp-2); }
  .sm-pt-head { display: flex; align-items: baseline; gap: var(--sp-3); }
  .sm-pt-n { font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .sm-pt-cue { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-text); }
  .sm-pt-row { display: flex; align-items: center; gap: var(--sp-2); }
  .sm-pt-row :global(input.ctl-input) { flex: 1 1 0; min-width: 0; }
</style>
