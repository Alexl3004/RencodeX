<!--
  DockAlerts — à droite de la barre du bas : contrôles avant encodage (disque, collisions de noms) et
  « N tâches en cours » (analyse, encodage, extraction) → popover de détail. Chacun n'apparaît que s'il y a
  quelque chose à signaler. (Ex-parties de FilesSummary, qui vivait au-dessus du tableau.)
-->
<script lang="ts">
  import TasksPopover from "$components/TasksPopover.svelte";
  import PreflightPopover from "$components/PreflightPopover.svelte";
  import { collectPreflight } from "$lib/stores/encoding/preflightCheck";
  import { attentionCount, needsAttention, type PreflightReport } from "$lib/stores/encoding/preflight";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { useRunningTasks } from "$lib/stores/encoding/useRunningTasks.svelte";
  import { Loader, TriangleAlert } from "@lucide/svelte";

  const running = useRunningTasks();

  // Mêmes fichiers que le prochain « Encoder » ; anti-rebond, jamais bloquant, silencieux si tout va bien.
  let preflight = $state<PreflightReport | null>(null);
  let preflightSeq = 0;

  $effect(() => {
    const busy = encoder.encoding;
    let jobs: ReturnType<typeof encoder.previewJobs> = [];
    if (!busy) {
      try { jobs = encoder.previewJobs(); } catch { jobs = []; } // un aperçu ne doit jamais casser l'écran
    }
    const policy = encoder.onOutputExists;
    const seq = ++preflightSeq;
    if (jobs.length === 0) {
      preflight = null;
      return;
    }
    const timer = setTimeout(async () => {
      const report = await collectPreflight(jobs, policy);
      if (seq === preflightSeq) preflight = report;
    }, 500);
    return () => clearTimeout(timer);
  });

  let preflightAttention = $derived(preflight !== null && needsAttention(preflight.level));
  let preflightCount = $derived(preflight ? attentionCount(preflight) : 0);
  let preflightLabel = $derived(
    `${preflightCount} point${preflightCount > 1 ? "s" : ""} à vérifier avant l'encodage`,
  );
</script>

{#if preflight && preflightAttention && !encoder.encoding}
  <PreflightPopover
    report={preflight}
    label={preflightLabel}
    triggerClass="tasks-btn preflight-btn preflight-btn--{preflight.level}"
  >
    <TriangleAlert class="ico" aria-hidden="true" />
    <span class="tasks-label">{preflightLabel}</span>
    <span class="tasks-count" aria-hidden="true">{preflightCount}</span>
  </PreflightPopover>
{/if}

{#if running.tasks.length > 0}
  <TasksPopover tasks={running.tasks} label={running.label} triggerClass="tasks-btn">
    <Loader class="ico {running.allPaused ? '' : 'tasks-spin'}" aria-hidden="true" />
    <span class="tasks-label">{running.label}</span>
    <span class="tasks-count" aria-hidden="true">{running.tasks.length}</span>
  </TasksPopover>
{/if}

<style>
  :global(.tasks-btn) {
    flex-shrink: 0;
    display: inline-flex; align-items: center; gap: 5px;
    padding: 2px 8px; min-width: 0;
    background: transparent; border: 1px solid transparent; border-radius: var(--radius-sm);
    color: var(--color-subtext); font: inherit; font-size: var(--fs-xs); cursor: pointer;
    transition: background calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  :global(.tasks-btn .ico) { width: 12px; height: 12px; flex-shrink: 0; }
  :global(.tasks-btn:hover), :global(.tasks-btn[data-state="open"]) { background: var(--color-surface); border-color: var(--color-border); }
  :global(.tasks-btn:focus-visible) { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  :global(.preflight-btn--warn .ico) { color: var(--color-warning); }
  :global(.preflight-btn--error .ico) { color: var(--color-danger); }
  :global(.tasks-btn .tasks-spin) { animation: tasks-spin 1.2s linear infinite; }
  :global(.tasks-btn .tasks-count) {
    display: none; min-width: 14px; padding: 0 4px; text-align: center;
    font-weight: 700; color: var(--color-text); background: var(--color-panel); border-radius: var(--r-ctl);
  }
  @keyframes tasks-spin { to { transform: rotate(360deg); } }
  /* Fenêtre étroite : le libellé cède la place au seul compteur. */
  @media (max-width: 1040px) {
    :global(.tasks-btn .tasks-label) { display: none; }
    :global(.tasks-btn .tasks-count) { display: inline-block; }
  }
</style>
