<!--
  SyncPanel — réglage du calage : décalage global, calage sur une réplique, calage à deux points, presets de cadence,
  réinitialisation, et affichage permanent « avant → après » de la réplique sélectionnée (à défaut, de l'active).
  Le calcul est celui de `subtitleModel` (via le store) ; ici on ne fait que saisir et afficher.
-->
<script lang="ts">
  import { Button, Field, Note, Segmented } from "#components/base";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { FPS_PRESETS, formatTimestamp, parseTimeInput, type TwoPointDraft } from "#lib/subtitles/syncModel";

  let { sync }: { sync: SyncStore } = $props();

  let offsetText = $state<string | null>(null); // null : le champ affiche l'offset courant
  let message = $state<string | null>(null);
  let twoPoint = $state(false);
  let p1 = $state<TwoPointDraft>({ cueIndex: null, time: "" });
  let p2 = $state<TwoPointDraft>({ cueIndex: null, time: "" });

  const run = (err: string | null) => { message = err; };

  function commitOffset() {
    const raw = offsetText;
    offsetText = null;
    if (raw === null) return;
    const n = Number(raw.trim().replace(",", "."));
    run(raw.trim() === "" || !Number.isFinite(n) ? "Le décalage doit être un nombre de millisecondes." : sync.setOffset(n));
  }

  const nudge = (delta: number) => run(sync.setOffset(sync.offsetMs + delta));

  const cueLabel = (i: number | null) => {
    const c = i !== null ? sync.originalTrack.cues[i] : undefined;
    return c ? `réplique ${c.index} (${formatTimestamp(c.startMs)})` : "aucune réplique choisie";
  };
  const useSelected = (p: TwoPointDraft) => ({ ...p, cueIndex: sync.selectedCueIndex });
  const useCurrent = (p: TwoPointDraft) => ({ ...p, time: formatTimestamp(sync.currentTimeMs).replace(",", ".") });

  function compute() {
    const err = sync.applyTwoPointSync(p1, p2);
    run(err);
    if (!err) twoPoint = false;
  }

  const ba = $derived(sync.beforeAfter);
  const presetOptions = FPS_PRESETS.map((p) => ({ id: p.id as string, label: p.label }));
</script>

<section class="panel" aria-label="Calage">
  <div class="main">
    <div class="offset">
      <span class="lbl">Décalage global (ms)</span>
      <div class="nudge">
        <Button size="sm" variant="secondary" onclick={() => nudge(-1000)}>−1 s</Button>
        <Button size="sm" variant="secondary" onclick={() => nudge(-100)}>−100 ms</Button>
        <Field
          mono
          size="sm"
          class="w-24"
          aria-label="Décalage global en millisecondes"
          value={offsetText ?? String(sync.offsetMs)}
          oninput={(e) => (offsetText = e.currentTarget.value)}
          onblur={commitOffset}
          onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitOffset(); } }}
        />
        <Button size="sm" variant="secondary" onclick={() => nudge(100)}>+100 ms</Button>
        <Button size="sm" variant="secondary" onclick={() => nudge(1000)}>+1 s</Button>
      </div>
      <p class="scale">Échelle : <span class="mono">{sync.scale.toFixed(5)}</span></p>
    </div>

    <div class="ba" aria-live="polite">
      <span class="lbl">Avant → après</span>
      {#if ba}
        <p class="mono">{formatTimestamp(ba.beforeStart)} → {formatTimestamp(ba.beforeEnd)}</p>
        <p class="mono after">{formatTimestamp(ba.afterStart)} → {formatTimestamp(ba.afterEnd)}</p>
      {:else}
        <p class="none">Aucune réplique active ni sélectionnée.</p>
      {/if}
    </div>
  </div>

  <div class="actions">
    <Button
      size="sm"
      variant="primary"
      disabled={sync.selectedCueIndex === null}
      title="Place la réplique sélectionnée à l'instant de l'image affichée"
      onclick={() => run(sync.syncOnSelectedCue())}
    >Caler sur la réplique sélectionnée</Button>
    <Button size="sm" variant="secondary" onclick={() => (twoPoint = !twoPoint)} aria-expanded={twoPoint}>Calage à deux points</Button>
    <Button size="sm" variant="ghost" disabled={!sync.dirty} onclick={() => { sync.reset(); message = null; }}>Réinitialiser le calage</Button>
  </div>

  {#if twoPoint}
    <div class="two">
      {#each [{ n: 1, p: p1 }, { n: 2, p: p2 }] as it (it.n)}
        <div class="pt">
          <span class="lbl">Point {it.n} : {cueLabel(it.p.cueIndex)}</span>
          <div class="pt-row">
            <Button size="sm" variant="secondary" disabled={sync.selectedCueIndex === null}
              onclick={() => { if (it.n === 1) p1 = useSelected(p1); else p2 = useSelected(p2); }}>Utiliser la réplique sélectionnée</Button>
            <Field mono size="sm" class="w-32" placeholder="HH:MM:SS.mmm" aria-label={`Instant vidéo du point ${it.n}`}
              value={it.p.time}
              invalid={it.p.time !== "" && parseTimeInput(it.p.time) === null}
              oninput={(e) => { const v = e.currentTarget.value; if (it.n === 1) p1 = { ...p1, time: v }; else p2 = { ...p2, time: v }; }} />
            <Button size="sm" variant="ghost"
              onclick={() => { if (it.n === 1) p1 = useCurrent(p1); else p2 = useCurrent(p2); }}>Position courante</Button>
          </div>
        </div>
      {/each}
      <div class="pt-row"><Button size="sm" variant="primary" onclick={compute}>Calculer</Button></div>
    </div>
  {/if}

  <div class="fps">
    <Segmented
      label="Presets de cadence (images par seconde)"
      compact
      options={presetOptions}
      value={sync.fpsPreset ?? ""}
      onchange={(id) => {
        const p = FPS_PRESETS.find((x) => x.id === id);
        if (p) run(sync.applyFpsPreset(p.from, p.to, p.id));
      }}
    />
  </div>

  {#if message}<Note tone="warn">{message}</Note>{/if}
</section>

<style>
  .panel { display: flex; flex-direction: column; gap: var(--sp-3, 12px); }
  .main { display: flex; flex-wrap: wrap; gap: var(--sp-4, 16px); justify-content: space-between; }
  .lbl { font-size: var(--fs-xs); color: var(--color-subtext); }
  .nudge { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1, 4px); margin-top: 2px; }
  .scale { margin: var(--sp-1, 4px) 0 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .mono { font-family: var(--font-mono), monospace; font-variant-numeric: tabular-nums; }
  .ba { min-width: 230px; display: flex; flex-direction: column; gap: 2px; }
  .ba p { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .ba .after { color: var(--color-text); }
  .none { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .actions { display: flex; flex-wrap: wrap; gap: var(--sp-2, 8px); }
  .two { display: flex; flex-direction: column; gap: var(--sp-2, 8px); padding: var(--sp-2, 8px) var(--sp-3, 12px); border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-layer-2); }
  .pt { display: flex; flex-direction: column; gap: 4px; }
  .pt-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2, 8px); }
</style>
