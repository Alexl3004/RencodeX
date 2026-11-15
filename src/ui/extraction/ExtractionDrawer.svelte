<!--
  ExtractionDrawer — panneau latéral d'extraction de sous-titres.
  Non modal : la table reste utilisable. D2 : le panneau est une colonne du layout (à droite de l'inspecteur,
  voir +page.svelte) : il POUSSE le contenu au lieu de le recouvrir ; la largeur est prise sur la table.
  Ouvert depuis la barre d'outils, le menu contextuel ou le raccourci clavier.
  Étapes : plan (options + pistes) → progression → résultat.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { slide } from "svelte/transition";
  import { motionMs } from "#lib/motion";
  import { tick } from "svelte";
  import { X, FileDown, Ban, ArrowLeft, Pause, Play, SkipForward } from "@lucide/svelte";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import ExtractionOptions from "./ExtractionOptions.svelte";
  import ExtractionPlanTree from "./ExtractionPlanTree.svelte";
  import ExtractionResult from "./ExtractionResult.svelte";
  import { fileName } from "#lib/stores/extraction/extractionModel";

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
    transition:slide={{ axis: "x", duration: motionMs(150) }}
  >
   <div class="drawer-inner">
    <header class="head">
      <h2 id="extraction-title" tabindex="-1" bind:this={titleEl}>Extraction de sous-titres</h2>
      <Button variant="ghost" size="sm" class="icon-btn" aria-label="Fermer le panneau (Échap)" onclick={() => extraction.close()}>
        <X class="ico" aria-hidden="true" />
      </Button>
    </header>

    <div class="sr-only" role="status" aria-live="polite">{live}</div>

    <div class="body">
      {#if phase === "probing" && extraction.plan.length === 0}
        <div class="skeletons" aria-busy="true" aria-label="Analyse des fichiers…">
          <div class="skeleton sk"></div><div class="skeleton sk"></div><div class="skeleton sk sk--short"></div>
        </div>
      {:else if extraction.probeError}
        <div class="empty empty--err">{extraction.probeError}</div>
      {:else if extraction.plan.length === 0}
        <div class="empty">Sélectionnez des fichiers dans la liste pour voir leurs sous-titres.</div>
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
                <Button variant="ghost" size="sm" onclick={() => extraction.setAll(true)}>Tout cocher</Button>
                <Button variant="ghost" size="sm" onclick={() => extraction.setAll(false)}>Tout décocher</Button>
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
        <Button
          onclick={() => (paused ? extraction.resume() : extraction.pause())}
          title={paused ? "Reprendre l'extraction" : "Mettre l'extraction en pause"}
        >
          {#if paused}<Play class="ico" aria-hidden="true" /> Reprendre{:else}<Pause class="ico" aria-hidden="true" /> Pause{/if}
        </Button>
        <Button
          onclick={() => extraction.skip()}
          title="Ignorer ce fichier et passer au suivant"
        >
          <SkipForward class="ico" /> Suivant
        </Button>
        <Button variant="danger" onclick={() => extraction.cancel()}>
          <Ban class="ico" /> Annuler
        </Button>
      {:else if phase === "done"}
        <Button onclick={() => extraction.backToPlan()}>
          <ArrowLeft class="ico" /> Retour au plan
        </Button>
        <Button variant="primary" onclick={() => extraction.close()}>Fermer</Button>
      {:else}
        <Button onclick={() => extraction.close()}>Fermer</Button>
        <Button variant="primary"
          disabled={phase !== "ready" || c.selected === 0}
          onclick={() => extraction.start()}
          title="Ctrl+Entrée"
        >
          <FileDown class="ico" /> Extraire ({c.selected})
        </Button>
      {/if}
    </footer>
   </div>
  </div>
{/if}

<style>
  /* Colonne du layout (plus d'ancrage absolu). Le `slide` anime la largeur de cette coque ; le contenu garde une
     largeur fixe (`.drawer-inner`) pour ne pas se recomposer pendant l'animation. */
  .drawer { flex: 0 0 auto; min-height: 0; overflow: hidden; background: var(--color-layer-1); border-left: 1px solid var(--color-border); }
  .drawer-inner { width: clamp(360px, 34vw, 460px); height: 100%; display: flex; flex-direction: column; }
  .head { display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .head h2 { flex: 1; margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); outline: none; }
  .head :global(.btn.icon-btn) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  .head :global(.btn.icon-btn:hover) { color: var(--color-text); }
  .body { flex: 1; min-height: 0; overflow-y: auto; padding: var(--sp-5); display: flex; flex-direction: column; gap: var(--sp-5); }
  .summary { font-size: var(--fs-xs); color: var(--color-subtext); }
  .summary strong { color: var(--color-text); font-weight: 600; }
  .bulk { margin-left: var(--sp-4); display: inline-flex; gap: var(--sp-2); vertical-align: middle; }
  .bar { height: 4px; border-radius: var(--radius-full); background: var(--color-track); overflow: hidden; }
  .bar--paused .bar-fill { background: var(--color-warning); }
  .paused-tag { margin-left: var(--sp-3); font-weight: 600; color: var(--color-warning); }
  .bar-fill { height: 100%; border-radius: inherit; background: var(--color-accent-fill); transition: width calc(0.12s * var(--motion-scale, 1)) linear; }
  .empty { padding: var(--sp-7) var(--sp-5); text-align: center; font-size: var(--fs-sm); color: var(--color-subtext); }
  .empty--err { color: var(--color-danger); }
  .skeletons { display: flex; flex-direction: column; gap: var(--sp-4); }
  .sk { height: 44px; }
  .sk--short { width: 70%; }
  .foot { display: flex; justify-content: flex-end; gap: var(--sp-4); padding: var(--sp-4) var(--sp-5); border-top: 1px solid var(--color-border); background: var(--win-footer-bg); }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
