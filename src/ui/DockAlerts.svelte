<!--
  DockAlerts — bouton « N à voir » de la barre du bas (ProgressStrip) : contrôles avant encodage (disque, collisions de
  noms) et fichiers en échec réunis, détail au clic ; puis les tâches de FOND (analyse des fichiers ajoutés).
  Chacun n'apparaît que s'il y a quelque chose à signaler. L'encodage et l'extraction n'y figurent pas : la barre les
  montre déjà (un seul propriétaire par info).
-->
<script lang="ts">
  import TasksPopover from "#components/TasksPopover.svelte";
  import PreflightPopover, { type Failure } from "#components/PreflightPopover.svelte";
  import { collectPreflight } from "#lib/stores/encoding/preflightCheck";
  import { attentionCount, needsAttention, type PreflightReport } from "#lib/stores/encoding/preflight";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { useRunningTasks } from "#lib/stores/encoding/useRunningTasks.svelte";
  import { tasksLabel } from "#lib/stores/encoding/runningTasks";
  import { CircleAlert, Loader, TriangleAlert } from "@lucide/svelte";

  let { failures, onshow }: {
    /** Fichiers en échec de la liste ou du lot fini. */
    failures: readonly Failure[];
    onshow: (path: string) => void;
  } = $props();

  const running = useRunningTasks();
  // Seules les tâches de fond (analyse) : encodage / extraction sont déjà dans la bande.
  const background = $derived(running.tasks.filter((t) => t.kind === "analyse"));
  // « Analyse 2 sur 5 » (maquette L1-07) quand l'avancement est connu ; sinon le libellé générique.
  const backgroundLabel = $derived(
    background.length === 1 && encoder.analysis.total > 0
      ? `Analyse ${Math.min(encoder.analysis.done + 1, encoder.analysis.total)} sur ${encoder.analysis.total}`
      : tasksLabel(background),
  );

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
    const queuePaths = encoder.files.map((f) => f.path);
    const seq = ++preflightSeq;
    if (jobs.length === 0) {
      preflight = null;
      return;
    }
    const timer = setTimeout(async () => {
      const report = await collectPreflight(jobs, policy, queuePaths);
      if (seq === preflightSeq) preflight = report;
    }, 500);
    return () => clearTimeout(timer);
  });

  /** Contrôles à montrer : aucun pendant un encodage (ils parlent du prochain lancement). */
  const checks = $derived(preflight && needsAttention(preflight.level) && !encoder.encoding ? preflight : null);
  const checkCount = $derived(checks ? attentionCount(checks) : 0);
  const count = $derived(checkCount + failures.length);
  const severe = $derived(failures.length > 0 || checks?.level === "error");
  const label = $derived([
    checkCount > 0 ? `${checkCount} point${checkCount > 1 ? "s" : ""} à vérifier avant l'encodage` : "",
    failures.length > 0 ? `${failures.length} échec${failures.length > 1 ? "s" : ""}` : "",
  ].filter(Boolean).join(", "));
</script>

{#if count > 0}
  <PreflightPopover report={checks} {failures} {onshow} {label} triggerClass="see-btn {severe ? 'see-btn--error' : ''}">
    {#if severe}<CircleAlert class="ico" aria-hidden="true" />{:else}<TriangleAlert class="ico" aria-hidden="true" />{/if}
    <span>{count} à voir</span>
  </PreflightPopover>
{/if}

{#if background.length > 0}
  <TasksPopover tasks={background} label={backgroundLabel} triggerClass="tasks-btn">
    <Loader class="ico tasks-spin" aria-hidden="true" />
    <span class="tasks-label">{backgroundLabel}</span>
  </TasksPopover>
{/if}

<style>
  :global(.tasks-btn) {
    flex-shrink: 0; height: var(--ctl-h-lg);
    display: inline-flex; align-items: center; gap: var(--sp-3);
    padding: 0 var(--sp-4); min-width: 0;
    background: transparent; border: 0; border-radius: var(--r-ctl);
    color: var(--color-subtext); font: inherit; font-size: var(--fs-xs); font-weight: 500;
    transition: background calc(0.12s * var(--motion-scale, 1));
  }
  :global(.tasks-btn .ico) { width: 14px; height: 14px; flex-shrink: 0; }
  :global(.tasks-btn:hover), :global(.tasks-btn[data-state="open"]) { background: var(--hover-veil); color: var(--color-text); }
  /* « N à voir » : pilule, la couleur ne porte que sur l'icône. */
  :global(.see-btn) {
    flex-shrink: 0; display: inline-flex; align-items: center; gap: var(--sp-3); height: var(--ctl-h-md); padding: 0 var(--sp-5);
    border: 1px solid var(--color-border2); border-radius: var(--radius-full); background: var(--color-layer-2);
    color: var(--color-text); font: inherit; font-size: var(--fs-body); font-weight: 400;
  }
  :global(.see-btn:hover), :global(.see-btn[data-state="open"]) { background: linear-gradient(var(--hover-veil), var(--hover-veil)), var(--color-layer-2); }
  :global(.see-btn .ico) { color: var(--color-warning); }
  :global(.see-btn--error .ico) { color: var(--color-danger); }
  :global(.tasks-btn .tasks-spin) { animation: tasks-spin 1.2s linear infinite; }
  :global(.tasks-btn .tasks-count) {
    /* Compteur : même pilule que celui du rail (forme unique des compteurs numériques). */
    display: none; min-width: 16px; height: 16px; padding: 0 var(--sp-2); box-sizing: border-box; text-align: center;
    font-size: var(--fs-2xs); font-weight: 600; line-height: 16px; font-variant-numeric: tabular-nums;
    color: var(--color-text); background: var(--pressed-veil); border-radius: var(--radius-full);
  }
  @keyframes tasks-spin { to { transform: rotate(360deg); } }
  /* Fenêtre étroite : le libellé cède la place au seul compteur. */
  @media (max-width: 1200px) {
    :global(.tasks-btn .tasks-label) { display: none; }
    :global(.tasks-btn .tasks-count) { display: inline-block; }
  }
</style>
