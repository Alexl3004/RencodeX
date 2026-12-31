<!--
  DockAlerts — rendu DANS la partie droite de la barre d'état (ProgressStrip), en segments plats : contrôles avant encodage (disque, collisions
  de noms) et tâches de FOND (analyse des fichiers ajoutés) → popover de détail. Chacun n'apparaît que s'il
  y a quelque chose à signaler.
  L'encodage et l'extraction ne figurent plus ici : ils sont déjà l'objet de la bande elle-même (un seul
  propriétaire par info). L'ancien second déclencheur de ce popover (pastille de la barre du haut) a disparu.
-->
<script lang="ts">
  import TasksPopover from "#components/TasksPopover.svelte";
  import PreflightPopover from "#components/PreflightPopover.svelte";
  import { collectPreflight } from "#lib/stores/encoding/preflightCheck";
  import { attentionCount, needsAttention, type PreflightReport } from "#lib/stores/encoding/preflight";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { useRunningTasks } from "#lib/stores/encoding/useRunningTasks.svelte";
  import { tasksLabel } from "#lib/stores/encoding/runningTasks";
  import { Loader, TriangleAlert } from "@lucide/svelte";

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

  let preflightAttention = $derived(preflight !== null && needsAttention(preflight.level));
  let preflightCount = $derived(preflight ? attentionCount(preflight) : 0);
  let preflightLabel = $derived(
    `${preflightCount} point${preflightCount > 1 ? "s" : ""} à vérifier avant l'encodage`,
  );
  /** Libellé court du bouton (maquette L1-15 : « ⚠ 2 contrôles ») ; la phrase complète reste l'étiquette accessible. */
  let preflightShort = $derived(`${preflightCount} contrôle${preflightCount > 1 ? "s" : ""}`);
</script>

{#if preflight && preflightAttention && !encoder.encoding}
  <PreflightPopover
    report={preflight}
    label={preflightLabel}
    triggerClass="tasks-btn preflight-btn preflight-btn--{preflight.level}"
  >
    <TriangleAlert class="ico" aria-hidden="true" />
    <span>{preflightShort}</span>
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
    flex-shrink: 0; align-self: stretch;
    display: inline-flex; align-items: center; gap: 5px;
    padding: 0 8px; min-width: 0;
    background: transparent; border: 0; border-radius: 0;
    color: var(--color-subtext); font: inherit; font-size: var(--fs-xs); font-weight: 500;
    transition: background calc(0.12s * var(--motion-scale, 1));
  }
  :global(.tasks-btn .ico) { width: 12px; height: 12px; flex-shrink: 0; }
  :global(.tasks-btn:hover), :global(.tasks-btn[data-state="open"]) { background: var(--color-surface); color: var(--color-text); }
  /* Contrôles avant encodage (maquette L1-15) : pastille sur la couche des groupes, coins de contrôle. */
  :global(.tasks-btn.preflight-btn) {
    align-self: center; height: var(--ctl-h-md); gap: var(--sp-3); padding: 0 var(--sp-4); margin: 0 var(--sp-3);
    border-radius: var(--r-ctl); background: var(--color-layer-2); color: var(--color-text); font-weight: 400;
  }
  :global(.tasks-btn.preflight-btn .ico) { width: 14px; height: 14px; }
  :global(.preflight-btn--warn .ico) { color: var(--color-warning); }
  :global(.preflight-btn--error .ico) { color: var(--color-danger); }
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
