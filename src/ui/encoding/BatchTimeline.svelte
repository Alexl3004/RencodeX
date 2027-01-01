<!--
  BatchTimeline — frise horaire du lot en cours, au-dessus de la file (visible pendant l'encodage, pause comprise).
    · en-tête : « Lot en cours · démarré 23:01 · fin prévue 23:42 · 41 min restantes · 6,2× », repliable (retenu) ;
    · un bloc par fichier, large en proportion de son temps d'encodage (`batchTimeline`) : terminé (gain), en cours
      (se remplit), en attente (heure prévue en infobulle), en erreur, ignoré ; trait « maintenant » ;
    · clic : le fichier dans l'inspecteur et la file défile jusqu'à lui ; clic droit / Maj+F10 : menu du fichier (celui
      de la file) ; clavier : un seul arrêt de tabulation, ← → Début Fin pour passer d'un bloc à l'autre, Entrée.
  `variant="strip"` : la frise seule, fine, à la place de la barre segmentée dans la barre du bas (mêmes blocs, même
  trait « maintenant », mêmes commandes ; heures et gains en infobulle).
  Lecture seule : Pause / Annuler restent dans la barre du bas.
-->
<script lang="ts">
  import { ChevronRight } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { clock, type TimelineBlock } from "#lib/encoding/batchTimeline";
  import { longDuration } from "#lib/fileTable/queueSummary";
  import { frNum } from "#lib/utils";

  let { onpick, oncontext, variant = "band" }: {
    /** Montre le fichier (inspecteur + défilement de la file). */
    onpick: (path: string) => void;
    /** Menu du fichier (celui de la file). */
    oncontext: (e: MouseEvent, path: string) => void;
    /** « band » : bande titrée au-dessus de la file ; « strip » : frise fine de la barre du bas. */
    variant?: "band" | "strip";
  } = $props();

  const t = $derived(batchRun.timeline);
  const p = $derived(encoder.progress);
  const remaining = $derived(p ? (p.file_total > 1 ? p.remaining_total : p.remaining_file) : 0);
  const done = $derived(t ? t.blocks.filter((b) => b.state === "done").length : 0);
  const meta = $derived.by(() => {
    if (!t) return "";
    const bits: string[] = [];
    if (batchRun.endedAt) return batchRun.startedAt ? `${clock(batchRun.startedAt)} → ${clock(batchRun.endedAt)}` : "";
    if (batchRun.startedAt) bits.push(`démarré ${clock(batchRun.startedAt)}`);
    if (t.timed && t.endMs) bits.push(`fin prévue ${clock(t.endMs)}`);
    if (remaining > 0) bits.push(`${longDuration(remaining) || "moins d'une minute"} restantes`);
    if (p && p.speed > 0.05) bits.push(`${frNum(p.speed, 1)}×`);
    if (!t.timed) bits.push("estimation en cours…");
    return bits.join(" · ");
  });

  // Terminés dont la vérification signale un point à voir : bloc en couleur d'avertissement.
  const toCheck = $derived(new Set(encoder.files.filter((f) => f.status === "done" && (f.result?.verify?.status === "warning" || f.result?.verify?.status === "failed")).map((f) => f.path)));

  function tip(b: TimelineBlock): string {
    const head = b.name;
    if (b.state === "done") return `${head}\nTerminé${toCheck.has(b.path) ? " · à vérifier" : ""}${b.gain ? ` · ${b.gain}` : ""}`;
    if (b.state === "run") return `${head}\nEn cours · ${Math.round(b.progress * 100)} %${b.endMs ? ` · fin vers ${clock(b.endMs)}` : ""}`;
    if (b.state === "error") return `${head}\nÉchec`;
    if (b.state === "cancelled") return `${head}\nAnnulé`;
    if (b.state === "skipped") return `${head}\nIgnoré`;
    return `${head}\nEn attente${b.startMs ? ` · vers ${clock(b.startMs)}` : ""}`;
  }

  // ── Clavier : un seul arrêt de tabulation (le bloc en cours par défaut) ──
  let rowEl = $state<HTMLDivElement | null>(null);
  let roving = $state<string | null>(null);
  const tabPath = $derived(
    t && t.blocks.some((b) => b.path === roving) ? roving : (t?.blocks.find((b) => b.state === "run")?.path ?? t?.blocks[0]?.path ?? null),
  );
  function onKey(e: KeyboardEvent) {
    if (!t) return;
    const i = t.blocks.findIndex((b) => b.path === tabPath);
    let next = -1;
    if (e.key === "ArrowRight") next = Math.min(t.blocks.length - 1, i + 1);
    else if (e.key === "ArrowLeft") next = Math.max(0, i - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = t.blocks.length - 1;
    if (next < 0) return;
    // La file écoute aussi les flèches sur `window` (curseur de fichier) : ici, elles sont pour la frise.
    e.preventDefault();
    e.stopPropagation();
    roving = t.blocks[next].path;
    rowEl?.querySelector<HTMLElement>(`[data-bt-path="${CSS.escape(roving)}"]`)?.focus();
  }
</script>

{#snippet row(strip: boolean)}
  <div class="bt-row" class:bt-row--strip={strip} bind:this={rowEl} role="group" aria-label="Fichiers du lot">
    {#each t?.blocks ?? [] as b (b.path)}
      <Button variant="ghost" class="bt-b bt-b--{b.state} {b.state === 'done' && toCheck.has(b.path) ? 'bt-b--warn' : ''}" style="flex-grow: {b.frac}"
        tabindex={tabPath === b.path ? 0 : -1} data-bt-path={b.path} title={tip(b)}
        aria-label={tip(b).replace("\n", ", ")} aria-current={b.state === "run" ? "step" : undefined}
        onclick={() => { roving = b.path; onpick(b.path); }}
        oncontextmenu={(e) => { e.preventDefault(); roving = b.path; oncontext(e, b.path); }}
        onfocus={() => (roving = b.path)} onkeydown={onKey}>
        {#if b.state === "run"}<span class="bt-fill" style:width="{b.progress * 100}%" aria-hidden="true"></span>{/if}
        {#if !strip}
          <span class="bt-l">{b.label}</span>
          {#if b.gain}<span class="bt-g">{b.gain}</span>{:else if b.state === "run"}<span class="bt-g">{Math.round(b.progress * 100)} %</span>{/if}
        {/if}
      </Button>
    {/each}
    {#if t?.timed && !batchRun.endedAt}
      <span class="bt-now" style:left="{t.nowFrac * 100}%" aria-hidden="true"></span>
    {/if}
  </div>
{/snippet}

{#if t && variant === "strip"}
  <div class="bt bt--strip" class:bt--paused={encoder.paused}>{@render row(true)}</div>
{:else if t}
  <section class="bt" class:bt--paused={encoder.paused} aria-label={batchRun.endedAt ? "Frise du lot terminé" : "Frise du lot en cours"}>
    <div class="bt-head">
      <Button variant="ghost" size="sm" class="bt-toggle" aria-expanded={!batchRun.collapsed}
        title={batchRun.collapsed ? "Afficher la frise du lot" : "Replier la frise du lot"}
        onclick={() => batchRun.setCollapsed(!batchRun.collapsed)}>
        <ChevronRight class="ico-sm chev-toggle {batchRun.collapsed ? '' : 'chev-toggle--open'}" aria-hidden="true" />
        <span class="bt-title">{batchRun.endedAt ? "Lot terminé" : encoder.paused ? "Lot en pause" : "Lot en cours"}</span>
      </Button>
      <span class="bt-count">{done}/{t.blocks.length}</span>
      <span class="bt-meta">{meta}</span>
    </div>

    {#if !batchRun.collapsed}
      <div class="bt-body">
        {#if t.ticks.length > 0}
          <div class="bt-axis" aria-hidden="true">
            {#each t.ticks as k (k.label)}<span class="bt-tick" style:left="{k.frac * 100}%">{k.label}</span>{/each}
          </div>
        {/if}
        {@render row(false)}
      </div>
    {/if}
  </section>
{/if}

<style>
  /* Bande posée sous la barre de la file : couche 1, filet bas ; aucune ombre (contenu posé). */
  .bt { flex: none; display: flex; flex-direction: column; background: var(--color-layer-1); border-bottom: 1px solid var(--color-border); }
  .bt-head { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-md); padding: 0 var(--sp-5) 0 var(--sp-3); }
  .bt :global(.btn.bt-toggle) { gap: var(--sp-2); padding: 0 var(--sp-2); font-weight: 400; }
  .bt-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .bt--paused .bt-title { color: var(--color-warning); }
  .bt-count { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .bt-meta { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }

  .bt-body { display: flex; flex-direction: column; gap: var(--sp-2); padding: 0 var(--sp-5) var(--sp-4); }
  .bt-axis { position: relative; height: 14px; }
  .bt-tick { position: absolute; top: 0; transform: translateX(-50%); font-size: var(--fs-2xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .bt-tick::after { content: ""; position: absolute; left: 50%; top: 14px; width: 1px; height: 4px; background: var(--color-border2); }

  .bt-row { position: relative; display: flex; gap: 2px; height: 36px; }
  /* Bloc : largeur = part du temps du lot ; l'étiquette se masque d'elle-même quand le bloc est trop étroit. */
  .bt :global(.btn.bt-b) {
    position: relative; flex: 1 1 0; min-width: 2px; height: 100%; min-height: 0; padding: 0 var(--sp-2);
    display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 0;
    overflow: hidden; border: 1px solid transparent; border-radius: var(--r-ctl); font-weight: 400; text-align: left;
  }
  .bt :global(.btn.bt-b--done) { background: color-mix(in srgb, var(--color-success) 22%, var(--color-layer-1)); }
  .bt :global(.btn.bt-b--done.bt-b--warn) { background: color-mix(in srgb, var(--color-warning) 24%, var(--color-layer-1)); }
  .bt :global(.btn.bt-b--run) { background: var(--color-track); border-color: var(--color-accent); }
  .bt :global(.btn.bt-b--next) { background: var(--color-layer-0); border-color: var(--color-border2); }
  .bt :global(.btn.bt-b--error) { background: color-mix(in srgb, var(--color-danger) 24%, var(--color-layer-1)); }
  .bt :global(.btn.bt-b--skipped), .bt :global(.btn.bt-b--cancelled) { background: var(--color-layer-0); border-color: var(--color-border); border-style: dashed; }
  .bt--paused :global(.btn.bt-b--run) { border-color: var(--color-warning); }
  .bt :global(.btn.bt-b:focus-visible) { box-shadow: var(--sh-focus-ring); z-index: 1; }
  .bt-fill { position: absolute; inset: 0 auto 0 0; background: color-mix(in srgb, var(--color-accent-fill) 30%, transparent); pointer-events: none; }
  .bt-l, .bt-g { position: relative; max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: clip; line-height: 1.2; }
  .bt-l { font-size: var(--fs-2xs); font-weight: 600; color: var(--color-text); }
  .bt-g { font-size: var(--fs-2xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .bt :global(.btn.bt-b--next .bt-l) { font-weight: 400; color: var(--color-subtext); }
  /* Variante barre du bas : trait de 4 px au bord supérieur, couleurs pleines ; les blocs restent cliquables sur 12 px
     (le fond s'arrête au trait, le reste de la hauteur est transparent). */
  .bt--strip { background: none; border: 0; }
  .bt-row--strip { height: 12px; gap: 2px; }
  .bt-row--strip :global(.btn.bt-b) { padding: 0 0 8px; border: 0; border-radius: 0; background-clip: content-box; }
  .bt-row--strip :global(.btn.bt-b--done) { background-color: var(--color-success); }
  .bt-row--strip :global(.btn.bt-b--done.bt-b--warn) { background-color: var(--color-warning); }
  .bt-row--strip :global(.btn.bt-b--run) { background-color: var(--color-track); }
  .bt-row--strip :global(.btn.bt-b--next), .bt-row--strip :global(.btn.bt-b--skipped), .bt-row--strip :global(.btn.bt-b--cancelled) { background-color: var(--color-track); }
  .bt-row--strip :global(.btn.bt-b--error) { background-color: var(--color-danger); }
  .bt-row--strip .bt-fill { bottom: 8px; background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); }
  .bt--paused .bt-row--strip .bt-fill { background: var(--color-warning); }
  .bt-row--strip .bt-now { top: 0; bottom: 5px; }
  /* « Maintenant » : trait fin d'accent lisible, au-dessus des blocs. */
  .bt-now { position: absolute; top: -4px; bottom: -4px; width: 2px; margin-left: -1px; background: var(--color-accent); border-radius: 1px; pointer-events: none; z-index: 2; }
</style>
