<!--
  ExtractionFoot — pied du panneau d'extraction, de hauteur fixe : une phrase (ce qui sera extrait, l'avancement, le bilan), la
  barre de progression, puis les actions de l'étape en cours.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { plural } from "#lib/utils";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { fileName } from "#lib/stores/extraction/extractionModel";
  import { doneLine } from "#lib/stores/extraction/extractionView";
  import { appLog, appLogFail } from "#lib/stores/app/appLog";

  const phase = $derived(extraction.phase);
  const paused = $derived(extraction.paused);
  const c = $derived(extraction.counts);
  const prog = $derived(extraction.progress);
  const s = $derived(extraction.summary);
  const done = $derived(phase === "done" && s ? doneLine(s) : null);
  const percent = $derived(Math.round(prog?.percent ?? 0));
  // Archive : un seul chemin (toutes les pistes « ok » pointent dessus).
  const okPaths = $derived(s?.zip_path ? [s.zip_path] : (s?.results ?? []).filter((r) => r.status === "ok").map((r) => r.out_path));

  // Confirmation en place : « Copié » pendant 1,2 s.
  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(copyTimer));
  async function copyPaths() {
    try {
      await navigator.clipboard.writeText(okPaths.join("\n"));
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1200);
      appLog(`${plural(okPaths.length, "chemin")} copié${okPaths.length > 1 ? "s" : ""}`, "info");
    } catch (e) {
      appLogFail(e, "Copie impossible");
    }
  }
</script>

<footer class="xf">
  <div class="line">
    {#if extraction.running}
      <span class="cut" title={prog?.path}>{prog ? fileName(prog.path) : "Démarrage…"}</span>
      {#if paused}<span class="end warn">En pause</span>{:else if prog}<span class="end">Fichier {prog.fileIndex + 1} sur {prog.fileTotal}, {percent} %</span>{/if}
    {:else if done}
      <span class={["cut", done.tone]} title={done.text}>{done.text}</span>
      {#if okPaths.length > 0}<Button variant="ghost" size="sm" class="copy" onclick={copyPaths}>{copied ? "Copié" : okPaths.length > 1 ? "Copier les chemins" : "Copier le chemin"}</Button>{/if}
    {:else}
      <span class="cut">{c.selected > 0 ? `${plural(c.selected, "sous-titre")} de ${plural(c.files, "fichier")}` : extraction.plan.length > 0 ? "Cochez au moins un sous-titre" : ""}</span>
    {/if}
  </div>
  <div class={["bar", extraction.running && "bar--on", paused && "bar--paused"]}
    role={extraction.running ? "progressbar" : undefined} aria-label={extraction.running ? "Progression du fichier en cours" : undefined}
    aria-valuemin={extraction.running ? 0 : undefined} aria-valuemax={extraction.running ? 100 : undefined} aria-valuenow={extraction.running ? percent : undefined}>
    {#if extraction.running}<div class="bar-fill progress-fill" style:transform="scaleX({percent / 100})"></div>{/if}
  </div>
  <div class="actions">
    {#if extraction.running}
      <Button class="first pause" onclick={() => (paused ? extraction.resume() : extraction.pause())}>{paused ? "Reprendre" : "Pause"}</Button>
      <Button title="Ne pas extraire ce fichier et passer au suivant" onclick={() => extraction.skip()}>Passer ce fichier</Button>
      <Button variant="danger" class="stop" title="Arrêter l'extraction ; les sous-titres déjà extraits sont gardés" onclick={() => extraction.cancel()}>Arrêter</Button>
    {:else if phase === "done"}
      <Button class="first" title="Revenir à la liste pour extraire autre chose" onclick={() => extraction.backToPlan()}>Retour</Button>
      {#if s && s.errors > 0}<Button onclick={() => extraction.retryFailed()}>{s.errors > 1 ? "Réessayer les échecs" : "Réessayer l'échec"}</Button>{/if}
      {#if okPaths.length > 0}<Button variant="primary" onclick={() => extraction.reveal(okPaths[0])}>Ouvrir le dossier</Button>
      {:else}<Button variant="primary" onclick={() => extraction.close()}>Fermer</Button>{/if}
    {:else}
      <Button class="first" onclick={() => extraction.close()}>Fermer</Button>
      <Button variant="primary" class="go" disabled={phase !== "ready" || c.selected === 0} title="Ctrl+Entrée" onclick={() => extraction.start()}>Extraire {plural(c.selected, "sous-titre")}</Button>
    {/if}
  </div>
</footer>

<style>
  .xf { flex: none; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-4); padding: var(--sp-4) var(--sp-6) var(--sp-5); background: var(--color-layer-1); border-top: 1px solid var(--color-border); font-size: var(--fs-sm); }
  .line { display: flex; align-items: center; gap: var(--sp-4); height: var(--ctl-h-sm); }
  .cut { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .end { flex: none; font-variant-numeric: tabular-nums; }
  .ok { color: var(--color-success); }
  .warn { color: var(--color-warning); }
  .line :global(.copy) { flex: none; margin-right: calc(-1 * var(--sp-4)); font-weight: 400; }
  .bar { height: 3px; border-radius: var(--radius-full); overflow: hidden; }
  .bar--on { background: var(--color-track); }
  .bar-fill { background: var(--color-accent-fill); }  /* remplissage : .progress-fill (app.css) */
  .bar--paused .bar-fill { background: var(--color-warning); }
  .actions { display: flex; justify-content: flex-end; gap: var(--sp-4); }
  .actions :global(.first) { margin-right: auto; }
  .actions :global(.pause) { min-width: 6rem; }
  /* Contour sans fond : le rouge reste lisible sur tous les thèmes. */
  .actions :global(.btn.stop:not(:hover)) { background: transparent; border-color: var(--color-danger); }
  .actions :global(.btn.stop:hover) { border-color: var(--color-danger); }
  .actions :global(.go) { min-width: 11rem; }
</style>
