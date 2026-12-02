<!--
  TasksPopover — détail des tâches de fond (analyse, encodage, extraction) avec leur avancement.
  Le déclencheur est fourni par l'appelant (`children`, `triggerClass`) : DockAlerts (bouton discret de la bande du bas, disponible sur tous les onglets). Lecture seule : pause et annulation
  restent dans le menu Fichier et la barre d'état (ProgressStrip).
  Les classes passées à `triggerClass` ne reçoivent pas le scope CSS de l'appelant : le style du
  déclencheur doit donc être écrit en `:global(...)` côté appelant.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { Popover, Portal } from "@skeletonlabs/skeleton-svelte";
  import Num from "#components/Num.svelte";
  import type { RunningTask } from "#lib/stores/encoding/runningTasks";

  let {
    tasks,
    label,
    placement = "top-end",
    triggerClass = "",
    children,
  }: {
    tasks: readonly RunningTask[];
    /** Texte lu par les lecteurs d'écran pour le déclencheur (« 2 tâches en cours »). */
    label: string;
    placement?: "top-end" | "bottom-end" | "top-start" | "bottom-start";
    triggerClass?: string;
    children: Snippet;
  } = $props();
</script>

<Popover positioning={{ placement }}>
  <Popover.Trigger class={triggerClass} title="Voir les tâches en cours" aria-label="{label}. Afficher le détail">
    {@render children()}
  </Popover.Trigger>
  <Portal>
    <Popover.Positioner>
      <Popover.Content class="tasks-popover" aria-label="Tâches en cours">
        <p class="tasks-title">Tâches en cours</p>
        <ul class="tasks-list">
          {#each tasks as t (t.kind)}
            <li class="task">
              <div class="task-head">
                <span class="task-name">{t.title}</span>
                {#if t.paused}<span class="task-tag">En pause</span>
                {:else if t.percent !== null}<span class="task-pct"><Num value={Math.floor(t.percent)} /> %</span>{/if}
              </div>
              <span class="task-detail" title={t.detail}>{t.detail}</span>
              <div
                class="task-bar"
                class:task-bar--indeterminate={t.percent === null && !t.paused}
                role="progressbar"
                aria-label={t.title}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={t.percent === null ? undefined : Math.floor(t.percent)}
              >
                {#if t.percent !== null}<div class="task-fill progress-fill" class:task-fill--paused={t.paused} style:transform="scaleX({t.percent / 100})"></div>{/if}
              </div>
            </li>
          {/each}
        </ul>
      </Popover.Content>
    </Popover.Positioner>
  </Portal>
</Popover>

<style>
  /* Le contenu est rendu dans un Portal : hors du scope du composant, d'où :global. */
  :global(.tasks-popover) {
    display: flex; flex-direction: column; gap: 8px; width: 300px; max-width: 90vw; padding: 10px 12px;
    border-radius: var(--r-card); border: 1px solid var(--color-border);
    background: var(--color-layer-3); box-shadow: var(--sh-popover); z-index: 60;
    font-family: var(--font-ui), sans-serif;
  }
  :global(.tasks-popover .tasks-title) { margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext2); }
  :global(.tasks-popover .tasks-list) { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 10px; }
  :global(.tasks-popover .task) { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  :global(.tasks-popover .task-head) { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
  :global(.tasks-popover .task-name) { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  :global(.tasks-popover .task-pct) { font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  :global(.tasks-popover .task-tag) { font-size: var(--fs-2xs); font-weight: 600; color: var(--color-subtext); background: var(--color-field); border-radius: var(--r-ctl); padding: 1px 6px; }
  :global(.tasks-popover .task-detail) { font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  :global(.tasks-popover .task-bar) { position: relative; height: 4px; border-radius: 999px; background: var(--color-field); overflow: hidden; }
  :global(.tasks-popover .task-fill) { background: var(--color-accent-fill); }  /* remplissage : .progress-fill (app.css) */
  :global(.tasks-popover .task-fill--paused) { opacity: 0.45; }
  :global(.tasks-popover .task-bar--indeterminate)::after {
    content: ""; position: absolute; inset: 0 auto 0 0; width: 35%; border-radius: 999px; background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge);
    animation: tasks-slide 1.2s ease-in-out infinite;
  }
  @keyframes tasks-slide { from { transform: translateX(-100%); } to { transform: translateX(300%); } }
</style>
