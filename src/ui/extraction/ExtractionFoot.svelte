<!--
  ExtractionFoot — pied de la fenêtre d'extraction : ce qui sera extrait, puis les actions de l'étape en cours.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { plural } from "#lib/utils";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";

  const phase = $derived(extraction.phase);
  const paused = $derived(extraction.paused);
  const c = $derived(extraction.counts);
  const s = $derived(extraction.summary);
  const firstOk = $derived(s?.zip_path ?? s?.results.find((r) => r.status === "ok")?.out_path ?? null);
</script>

<div class="xf">
  {#if extraction.running}
    <Button variant="danger" class="first stop" title="Arrêter l'extraction ; les sous-titres déjà extraits sont gardés" onclick={() => extraction.cancel()}>Arrêter</Button>
    <Button title="Ne pas extraire ce fichier et passer au suivant" onclick={() => extraction.skip()}>Passer ce fichier</Button>
    <Button variant="primary" class="pause" onclick={() => (paused ? extraction.resume() : extraction.pause())}>{paused ? "Reprendre" : "Pause"}</Button>
  {:else if phase === "done"}
    <Button variant="ghost" class="first" title="Revenir à la liste" onclick={() => extraction.backToPlan()}>Extraire autre chose</Button>
    {#if s && s.errors > 0}<Button onclick={() => extraction.retryFailed()}>{s.errors > 1 ? "Réessayer les échecs" : "Réessayer l'échec"}</Button>{/if}
    {#if firstOk}<Button variant="primary" onclick={() => extraction.reveal(firstOk)}>Ouvrir le dossier</Button>
    {:else}<Button variant="primary" onclick={() => extraction.close()}>Fermer</Button>{/if}
  {:else}
    <span class="sum">{c.selected > 0 ? `${plural(c.selected, "sous-titre")} de ${plural(c.files, "fichier")}` : extraction.plan.length > 0 ? "Cochez au moins un sous-titre" : ""}</span>
    <Button variant="ghost" onclick={() => extraction.close()}>Annuler</Button>
    <Button variant="primary" class="go" disabled={phase !== "ready" || c.selected === 0} title="Ctrl+Entrée" onclick={() => extraction.start()}>{c.selected > 0 ? `Extraire ${plural(c.selected, "sous-titre")}` : "Extraire"}</Button>
  {/if}
</div>

<style>
  .xf { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-4); }
  .sum { flex: 1; min-width: 0; font-size: var(--fs-sm); color: var(--color-subtext); }
  .xf :global(.first) { margin-right: auto; }
  .xf :global(.pause) { min-width: 6rem; }
  /* Contour sans fond : le rouge reste lisible sur tous les thèmes. */
  .xf :global(.btn.stop:not(:hover)) { background: transparent; border-color: var(--color-danger); }
  .xf :global(.btn.stop:hover) { border-color: var(--color-danger); }
  .xf :global(.go) { min-width: 11rem; }
</style>
