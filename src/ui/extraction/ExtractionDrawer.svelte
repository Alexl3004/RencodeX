<!--
  ExtractionDrawer — panneau latéral d'extraction de sous-titres.
  Non modal : la table de fichiers reste visible/utilisable derrière.
  Ouvert depuis la barre d'outils, le menu contextuel ou le raccourci clavier.
  Étapes : plan (options + pistes) → progression → résultat.
-->
<script lang="ts">
  import { fly } from "svelte/transition";
  import { tick } from "svelte";
  import { X, FileDown, Ban, ArrowLeft, Pause, Play, SkipForward } from "@lucide/svelte";
  import { extraction } from "$lib/stores/extraction/extraction.store.svelte";
  import ExtractionOptions from "./ExtractionOptions.svelte";
  import ExtractionPlanTree from "./ExtractionPlanTree.svelte";
  import ExtractionResult from "./ExtractionResult.svelte";
  import { fileName } from "$lib/stores/extraction/extractionModel";

  let panel = $state<HTMLElement | null>(null);
  let titleEl = $state<HTMLElement | null>(null);
  let opener: HTMLElement | null = null;

  const phase = $derived(extraction.phase);
  const paused = $derived(phase === "paused");
  /** En cours OU en pause : le lot n'est pas terminé, les réglages restent verrouillés. */
  const running = $derived(phase === "running" || paused);
  const c = $derived(extraction.counts);
  const prog = $derived(extraction.progress);

  // Focus : sur le titre à l'ouverture, rendu au déclencheur à la fermeture.
  $effect(() => {
    if (extraction.open) {
      opener = (document.activeElement as HTMLElement) ?? null;
      void tick().then(() => titleEl?.focus());
    } else if (opener) {
      opener.isConnected && opener.focus?.();
      opener = null;
    }
  });

  function onKeydown(e: KeyboardEvent) {
    if (!extraction.open) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      extraction.close(); // ferme le panneau ; l'extraction continue (Annuler dans la barre)
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && phase === "ready" && c.selected > 0) {
      e.preventDefault();
      void extraction.start();
    }
  }

  const live = $derived(
    running && prog
      ? `${paused ? "Extraction en pause" : "Extraction"} : fichier ${prog.fileIndex + 1} sur ${prog.fileTotal}`
      : phase === "done" && extraction.summary
        ? `Extraction terminée : ${extraction.summary.ok} extrait(s), ${extraction.summary.errors} erreur(s)`
        : "",
  );
</script>

<svelte:window onkeydown={onKeydown} />

{#if extraction.open}
  <div
    bind:this={panel}
    class="drawer"
    role="dialog"
    aria-modal="false"
    aria-labelledby="extraction-title"
    transition:fly={{ x: 40, duration: 160 }}
  >
    <header class="head">
      <h2 id="extraction-title" tabindex="-1" bind:this={titleEl}>Extraction de sous-titres</h2>
      <button type="button" class="icon-btn" aria-label="Fermer le panneau (Échap)" onclick={() => extraction.close()}>
        <X class="w-4 h-4" />
      </button>
    </header>

    <div class="sr-only" role="status" aria-live="polite">{live}</div>

    <div class="body">
      {#if phase === "probing" && extraction.plan.length === 0}
        <div class="skeletons" aria-busy="true" aria-label="Analyse des fichiers…">
          <div class="sk"></div><div class="sk"></div><div class="sk sk--short"></div>
        </div>
      {:else if extraction.probeError}
        <div class="empty empty--err">{extraction.probeError}</div>
      {:else if extraction.plan.length === 0}
        <div class="empty">Sélectionne des fichiers dans la liste pour voir leurs sous-titres.</div>
      {:else}
        {#if phase === "done"}
          <ExtractionResult />
        {/if}

        <div class="summary" aria-live="off">
          {#if phase === "ready" || phase === "probing"}
            <strong>{c.files}</strong> fichier{c.files > 1 ? "s" : ""} ·
            <strong>{c.selected}</strong> piste{c.selected > 1 ? "s" : ""} à extraire
            {#if c.skippedImage > 0} · {c.skippedImage} image{c.skippedImage > 1 ? "s" : ""} ignorée{c.skippedImage > 1 ? "s" : ""}{/if}
            {#if c.exists > 0} · {c.exists} existante{c.exists > 1 ? "s" : ""}{/if}
            {#if extraction.plan.length > 1 && phase === "ready"}
              <span class="bulk">
                <button type="button" class="link" onclick={() => extraction.setAll(true)}>Tout cocher</button>
                <button type="button" class="link" onclick={() => extraction.setAll(false)}>Tout décocher</button>
              </span>
            {/if}
          {:else if running && prog}
            Fichier <strong>{prog.fileIndex + 1}/{prog.fileTotal}</strong> · {fileName(prog.path)}
            {#if paused}<span class="paused-tag">En pause</span>{/if}
          {/if}
        </div>

        {#if running && prog}
          <div class="bar" class:bar--paused={paused} role="progressbar" aria-label="Progression du fichier en cours"
            aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(prog.percent)}>
            <div class="bar-fill" style:width="{prog.percent}%"></div>
          </div>
        {/if}

        {#if phase !== "done"}
          <ExtractionOptions disabled={running} />
        {/if}

        <ExtractionPlanTree plan={extraction.plan} locked={running || phase === "done"} />
      {/if}
    </div>

    <footer class="foot">
      {#if running}
        <button type="button" class="btn"
          onclick={() => (paused ? extraction.resume() : extraction.pause())}
          title={paused ? "Reprendre l'extraction" : "Mettre l'extraction en pause"}>
          {#if paused}<Play class="w-3.5 h-3.5" /> Reprendre{:else}<Pause class="w-3.5 h-3.5" /> Pause{/if}
        </button>
        <button type="button" class="btn" onclick={() => extraction.skip()}
          title="Ignorer ce fichier et passer au suivant">
          <SkipForward class="w-3.5 h-3.5" /> Suivant
        </button>
        <button type="button" class="btn btn--danger" onclick={() => extraction.cancel()}>
          <Ban class="w-3.5 h-3.5" /> Annuler
        </button>
      {:else if phase === "done"}
        <button type="button" class="btn" onclick={() => extraction.backToPlan()}>
          <ArrowLeft class="w-3.5 h-3.5" /> Retour au plan
        </button>
        <button type="button" class="btn btn--primary" onclick={() => extraction.close()}>Fermer</button>
      {:else}
        <button type="button" class="btn" onclick={() => extraction.close()}>Fermer</button>
        <button type="button" class="btn btn--primary"
          disabled={phase !== "ready" || c.selected === 0}
          onclick={() => extraction.start()}
          title="Ctrl+Entrée">
          <FileDown class="w-3.5 h-3.5" /> Extraire ({c.selected})
        </button>
      {/if}
    </footer>
  </div>
{/if}

<style>
  .drawer {
    position: absolute; top: 0; right: 0; bottom: 30px; /* au-dessus du .progress-dock (30px) */
    width: clamp(360px, 34vw, 460px); z-index: 30;
    display: flex; flex-direction: column;
    background: var(--color-panel); border-left: 1px solid var(--color-border);
    box-shadow: -8px 0 24px rgb(0 0 0 / 0.25);
  }
  .head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--color-border); }
  .head h2 { flex: 1; margin: 0; font-size: var(--fs-sm); font-weight: 700; color: var(--color-text); outline: none; }
  .head h2:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; border-radius: 4px; }
  .icon-btn { display: grid; place-items: center; width: 28px; height: 28px; border-radius: var(--radius-sm); border: 0; background: none; color: var(--color-subtext); cursor: pointer; }
  .icon-btn:hover { background: var(--color-surface); color: var(--color-text); }
  .icon-btn:focus-visible, .btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  .body { flex: 1; min-height: 0; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 12px; }
  .summary { font-size: var(--fs-xs); color: var(--color-subtext); }
  .bulk { margin-left: 8px; display: inline-flex; gap: 10px; }
  .link { background: none; border: 0; padding: 0; color: var(--color-accent); font-size: inherit; cursor: pointer; text-decoration: underline; }
  .link:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; border-radius: 2px; }
  .summary strong { color: var(--color-text); }
  .bar { height: 6px; border-radius: 3px; background: var(--color-surface); border: 1px solid var(--color-border); overflow: hidden; }
  .bar--paused .bar-fill { background: var(--color-warning); }
  .paused-tag { margin-left: 6px; padding: 1px 6px; border-radius: var(--r-ctl); font-weight: 600; color: var(--color-warning); border: 1px solid color-mix(in srgb, var(--color-warning) 35%, transparent); }
  .bar-fill { height: 100%; background: var(--color-accent); transition: width calc(0.12s * var(--motion-scale, 1)) linear; }
  .empty { padding: 28px 12px; text-align: center; font-size: var(--fs-sm); color: var(--color-subtext); }
  .empty--err { color: var(--color-danger); }
  .skeletons { display: flex; flex-direction: column; gap: 8px; }
  .sk { height: 44px; border-radius: var(--radius-sm); background: var(--color-surface); border: 1px solid var(--color-border); animation: pulse 1.2s ease-in-out infinite; }
  .sk--short { width: 70%; }
  @keyframes pulse { 50% { opacity: 0.5; } }
  :global(html[data-motion-os]:not([data-motion-os="always"])) .sk { animation: none; }
  .foot { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--color-border); }
  .btn { display: inline-flex; align-items: center; gap: 6px; padding: 7px 12px; border-radius: var(--radius-sm); border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-text); font-size: var(--fs-xs); font-weight: 600; cursor: pointer; }
  .btn:hover:not(:disabled) { border-color: var(--color-subtext2); }
  .btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .btn--primary { background: var(--color-accent); border-color: var(--color-accent); color: var(--color-surface); }
  .btn--danger { border-color: var(--color-danger); color: var(--color-danger); }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
