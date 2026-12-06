<!--
  ExtractionDrawer — panneau latéral d'extraction de sous-titres.
  Non modal : la table reste utilisable. D2 : le panneau est une colonne du layout (à droite de l'inspecteur,
  voir +page.svelte) : il POUSSE le contenu au lieu de le recouvrir ; la largeur est prise sur la table.
  Ouvert depuis la barre d'outils, le menu contextuel ou le raccourci clavier.
  Étapes : plan (options + pistes) → progression → résultat.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { plural } from "#lib/utils";
  import { tick } from "svelte";
  import { X, FileDown, Ban, ArrowLeft, Pause, Play, SkipForward, Check, Minus } from "@lucide/svelte";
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
  /** Langues présentes dans le plan : une puce par langue coche / décoche toutes ses pistes d'un coup. */
  const langs = $derived(extraction.langs);
  const showLangs = $derived(langs.length > 0 && langs.reduce((n, g) => n + g.total, 0) > 1);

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
        ? `Extraction terminée : ${plural(extraction.summary.ok, "extrait")}, ${plural(extraction.summary.errors, "erreur")}`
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
        {:else}
          <ExtractionOptions disabled={running} />
        {/if}

        {#if running && prog}
          <div class="line">
            <span>Fichier <strong>{prog.fileIndex + 1}</strong> sur {prog.fileTotal}</span>
            <span class="line-file" title={prog.path}>{fileName(prog.path)}</span>
            {#if paused}<span class="paused-tag">En pause</span>{/if}
            <span class="line-end">{Math.round(prog.percent)} %</span>
          </div>
          <div class="bar" class:bar--paused={paused} role="progressbar" aria-label="Progression du fichier en cours"
            aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(prog.percent)}>
            <div class="bar-fill progress-fill" style:transform="scaleX({prog.percent / 100})"></div>
          </div>
        {:else if phase === "ready" || phase === "probing"}
          <div class="line" aria-live="off">
            <span>
              <strong>{c.files}</strong> fichier{c.files > 1 ? "s" : ""} ·
              <strong>{c.selected}</strong> piste{c.selected > 1 ? "s" : ""}
              {#if c.skippedImage > 0}<span class="line-extra"> · {c.skippedImage} image{c.skippedImage > 1 ? "s" : ""} ignorée{c.skippedImage > 1 ? "s" : ""}</span>{/if}
              {#if c.exists > 0}<span class="line-extra"> · {c.exists} existante{c.exists > 1 ? "s" : ""}</span>{/if}
            </span>
            {#if extraction.plan.length > 1 && phase === "ready"}
              <span class="line-end bulk">
                <Button variant="ghost" size="sm" onclick={() => extraction.setAll(true)}>Tout</Button>
                <Button variant="ghost" size="sm" onclick={() => extraction.setAll(false)}>Aucune</Button>
              </span>
            {/if}
          </div>
          {#if showLangs && phase === "ready"}
            <div class="langs" role="group" aria-label="Cocher par langue">
              <span class="langs-lbl">Par langue</span>
              {#each langs as g (g.lang)}
                {@const all = g.sel === g.total}
                <Button variant="ghost" size="sm" class="lang-chip" aria-pressed={all}
                  title={all ? `Décocher les ${g.total} pistes « ${g.lang} »` : `Cocher les ${g.total} pistes « ${g.lang} »`}
                  onclick={() => extraction.setLangAll(g.lang, !all)}>
                  <span class="box" class:box--on={all} class:box--mixed={g.sel > 0 && !all} aria-hidden="true">
                    {#if all}<Check class="box-ico" />{:else if g.sel > 0}<Minus class="box-ico" />{/if}
                  </span>
                  <span class="lang-t">{g.lang}</span>
                  <span class="lang-n">{g.sel}/{g.total}</span>
                </Button>
              {/each}
            </div>
          {/if}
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
          <FileDown class="ico" /> Extraire {c.selected} piste{c.selected > 1 ? "s" : ""}
        </Button>
      {/if}
    </footer>
   </div>
  </div>
{/if}

<style>
  /* Colonne du layout (plus d'ancrage absolu) : prend sa largeur d'un coup (un seul recalcul de la file et de
     l'inspecteur, au lieu d'un par image) ; seul le contenu arrive en fondu (opacity, composité). Fermeture instantanée. */
  .drawer { flex: 0 0 auto; min-height: 0; overflow: hidden; background: var(--color-layer-1); border-left: 1px solid var(--color-border); }
  .drawer-inner {
    width: clamp(360px, 34vw, 460px); height: 100%; display: flex; flex-direction: column;
    animation: motion-fade calc(0.12s * var(--motion-scale, 1)) ease-out backwards;
  }
  .head { display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .head h2 { flex: 1; margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); outline: none; }
  .head :global(.btn.icon-btn) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  .head :global(.btn.icon-btn:hover) { color: var(--color-text); }
  /* Corps sans marge latérale : lignes et filets vont d'un bord à l'autre (grammaire du tableau). */
  .body { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; }
  .line { display: flex; align-items: center; gap: var(--sp-3); min-height: var(--ctl-h-md); padding: 0 var(--sp-3) 0 var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }
  .line strong { color: var(--color-text); font-weight: 600; }
  .line-file { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .line-end { margin-left: auto; flex: none; font-variant-numeric: tabular-nums; }
  .bulk { display: inline-flex; gap: var(--sp-1); }
  .bulk :global(.btn) { font-weight: 400; font-size: var(--fs-xs); color: var(--color-subtext); }
  .bulk :global(.btn:hover) { color: var(--color-text); }
  /* Puces de langue : une ligne qui passe à la ligne, alignée sur la marge du compteur ; même case que l'arbre. */
  .langs { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-2); padding: 0 var(--sp-3) var(--sp-3) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .langs-lbl { margin-right: var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext); }
  .langs :global(.btn.lang-chip) { gap: var(--sp-3); padding: 0 var(--sp-3); font-weight: 400; font-size: var(--fs-xs); color: var(--color-text); }
  .lang-t { color: var(--color-text); }
  .lang-n { font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .box { width: var(--sp-6); height: var(--sp-6); flex-shrink: 0; border-radius: var(--radius-xs); display: grid; place-items: center; border: 1px solid var(--color-control-stroke); color: var(--color-on-accent); }
  .box--on, .box--mixed { background: var(--color-accent-fill); border-color: var(--color-accent-fill); }
  .box :global(.box-ico) { width: var(--sp-5); height: var(--sp-5); stroke-width: 3; }
  .bar { height: 2px; background: var(--color-track); overflow: hidden; }
  .bar--paused .bar-fill { background: var(--color-warning); }
  .paused-tag { flex: none; font-weight: 600; color: var(--color-warning); }
  .bar-fill { background: var(--color-accent-fill); }  /* remplissage : .progress-fill (app.css) */
  .empty { padding: var(--sp-7) var(--sp-5); text-align: center; font-size: var(--fs-sm); color: var(--color-subtext); }
  .empty--err { color: var(--color-danger); }
  .skeletons { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-5); }
  .sk { height: 44px; }
  .sk--short { width: 70%; }
  .foot { display: flex; justify-content: flex-end; gap: var(--sp-4); padding: var(--sp-4) var(--sp-5); border-top: 1px solid var(--color-border); background: var(--win-footer-bg); }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
