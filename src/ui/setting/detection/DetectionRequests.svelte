<!-- DetectionRequests.svelte — Paramètres › Détection, « Requêtes » : les requêtes TMDB de la session et le rapport de détection
     (docs/dev/mesure-detection.md), sur toute la hauteur de la fenêtre. -->
<script lang="ts">
  import { Button, EmptyState } from "#components/base";
  import { detectionSettings as d } from "#lib/stores/prefs/detectionSettings.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { reportMarkdown } from "#lib/inspector/detectionReport";
  import { detectionHistory } from "#lib/stores/prefs/detectionHistory.svelte";
  import { COMMAND_LABELS, ORIGIN_LABELS, foundLabel, formatHistoryTime, formatTitle, summarizeHistory } from "#lib/stores/prefs/detectionHistory";

  const history = $derived(detectionHistory.entries);
  let copied = $state(false);
  async function copyReport() {
    try {
      await navigator.clipboard.writeText(reportMarkdown(encoder.files, d.active));
      copied = true;
      encoder.log(`Rapport de détection copié (${encoder.files.length} fichier${encoder.files.length > 1 ? "s" : ""})`, "success");
    } catch (e) {
      copied = false;
      encoder.log(`Copie du rapport de détection impossible : ${e}`, "warn");
    }
  }
</script>

<div class="rq">
  <div class="rq-bar">
    <div class="rq-sum"><strong>{summarizeHistory(history)}</strong><small>Les 100 dernières, effacées à la fermeture de l'app. Le rapport liste vos fichiers et le type trouvé, sans leur chemin.</small></div>
    <Button variant="secondary" class="rq-copy" disabled={encoder.files.length === 0} onclick={copyReport}>{copied ? "Rapport copié" : "Copier le rapport de détection"}</Button>
    <Button variant="secondary" disabled={history.length === 0} onclick={() => detectionHistory.clear()}>Effacer</Button>
  </div>
  <div class="rq-list">
    {#if history.length === 0}
      <EmptyState title="Aucune requête" description={d.active ? "Ajoutez des fichiers : chaque titre cherché apparaîtra ici." : "La détection est désactivée ou sans clé : aucune requête ne part."} />
    {:else}
      <table aria-label="Requêtes TMDB de la session">
        <thead><tr><th class="rq-time">Heure</th><th>Titre envoyé</th><th class="rq-kind">Demande</th><th class="rq-kind">Réponse de</th><th>Trouvé</th></tr></thead>
        <tbody>
          {#each history as e (e.id)}
            <tr>
              <td class="rq-num">{formatHistoryTime(e.at)}</td>
              <td class="rq-sel">{formatTitle(e)}{e.files > 1 ? ` (${e.files} fichiers)` : ""}</td>
              <td class="rq-kind">{COMMAND_LABELS[e.command]}</td>
              <td class="rq-kind">{e.origin ? ORIGIN_LABELS[e.origin] : "—"}</td>
              <td class={["rq-sel", (e.outcome === "error" || e.outcome === "unreachable") ? "rq-bad" : !e.matched && "rq-none"]}>{foundLabel(e)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
</div>

<style>
  .rq { flex: 1 0 auto; display: flex; flex-direction: column; gap: var(--sp-5); font-size: var(--fs-sm); color: var(--color-text); }
  .rq-bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); }
  .rq-sum { flex: 1 1 calc(var(--ctl-h-lg) * 6); min-width: 0; }
  .rq-sum strong { display: block; font-size: var(--fs-body-lg); font-weight: 600; }
  .rq-sum small { font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Même largeur avant et après la copie. */
  .rq-bar :global(.btn.rq-copy) { min-width: calc(var(--ctl-h-lg) * 5 + var(--sp-7)); }
  .rq-list { flex: 1 1 0; min-height: calc(var(--ctl-h-lg) * 6); overflow-y: auto; }
  table { width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; }
  th { position: sticky; top: 0; height: var(--ctl-h-md); padding: 0 var(--sp-4); text-align: left; font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); background: var(--color-layer-2); border-bottom: 1px solid var(--color-border2); }
  td { height: var(--ctl-h-md); padding: var(--sp-3) var(--sp-4); border-bottom: 1px solid var(--color-border); overflow-wrap: anywhere; }
  tbody tr:hover { background: var(--row-hover); }
  .rq-time { width: 12%; }
  th.rq-kind { width: 15%; }
  td.rq-kind { color: var(--color-subtext); }
  .rq-num { font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .rq-sel { user-select: text; }
  .rq-none { color: var(--color-warning); }
  .rq-bad { color: var(--color-danger); }
  @container win (max-width: 660px) {
    .rq-kind { display: none; }
    .rq-time { width: 20%; }
  }
</style>
