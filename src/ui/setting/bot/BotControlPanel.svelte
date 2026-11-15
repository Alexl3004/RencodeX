<script lang="ts">
  import { Zap, Pause, Play, Square, SkipForward } from "@lucide/svelte";
  import { fmtSecs } from "./botModel";
  import { Button } from "#components/base";
  import type { BotConnection } from "./botConnection.svelte";

  let { conn }: { conn: BotConnection } = $props();

  const progress = $derived(conn.progress);
  const disabled = $derived(!conn.encoding || !!conn.actionBusy);
</script>

<div class="control-panel">
  <div class="control-header">
    <Zap class="ico-sm text-subtext" aria-hidden="true" />
    <span class="control-title">Contrôle encodage</span>
    <span class="control-badge badge-encoding">En cours</span>
  </div>

  {#if progress}
    <div class="progress-block">
      <div class="progress-meta">
        <span class="progress-filename" title={progress.file_name}>{progress.file_name}</span>
        <span class="progress-pos">{progress.file_index + 1}/{progress.file_total}</span>
      </div>

      <div class="progress-bar-wrap" role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
        <div class="progress-bar" style="width: {progress.percent.toFixed(1)}%"></div>
      </div>

      <div class="progress-stats">
        <span class="prog-stat">
          <span class="prog-stat-label">%</span>
          <span class="prog-stat-val">{progress.percent.toFixed(1)}</span>
        </span>
        <span class="prog-stat">
          <span class="prog-stat-label">Vitesse</span>
          <span class="prog-stat-val">{progress.speed.toFixed(2)}x</span>
        </span>
        <span class="prog-stat">
          <span class="prog-stat-label">Restant</span>
          <span class="prog-stat-val">{fmtSecs(progress.remaining_file)}</span>
        </span>
        <span class="prog-stat">
          <span class="prog-stat-label">Total</span>
          <span class="prog-stat-val">{fmtSecs(progress.remaining_total)}</span>
        </span>
      </div>

      {#if conn.paused}
        <div class="paused-badge">
          <Pause class="ico-sm" />
          En pause
        </div>
      {/if}
    </div>
  {:else}
    {#if conn.encoding}
      <p class="control-empty">Encodage en cours, en attente de la première progression…</p>
    {:else}
      <p class="control-empty">Aucun encodage en cours. Les boutons seront actifs dès le démarrage.</p>
    {/if}
  {/if}

  <div class="control-btns">
    {#if !conn.paused}
      <Button variant="secondary" size="sm" onclick={() => conn.doAction("pause")} disabled={disabled && conn.actionBusy !== "pause"} busy={conn.actionBusy === "pause"} title="Mettre en pause">
        <Pause class="ico" aria-hidden="true" />
        Pause
      </Button>
    {:else}
      <Button size="sm" onclick={() => conn.doAction("resume")} disabled={disabled && conn.actionBusy !== "resume"} busy={conn.actionBusy === "resume"} title="Reprendre">
        <Play class="ico" aria-hidden="true" />
        Reprendre
      </Button>
    {/if}

    <Button variant="secondary" size="sm" onclick={() => conn.doAction("skip")} disabled={disabled && conn.actionBusy !== "skip"} busy={conn.actionBusy === "skip"} title="Passer au fichier suivant">
      <SkipForward class="ico" aria-hidden="true" />
      Suivant
    </Button>

    <Button variant="danger" size="sm" onclick={() => conn.doAction("cancel")} disabled={disabled && conn.actionBusy !== "cancel"} busy={conn.actionBusy === "cancel"} title="Annuler l'encodage">
      <Square class="ico" aria-hidden="true" />
      Annuler
    </Button>
  </div>
</div>

<style>
  /* Contrôle de l'encodage en cours : rangée sous la bande d'état (même fond de barre, filet dessous). */
  .control-panel { display: flex; flex-wrap: wrap; align-items: center; column-gap: var(--sp-6); background: var(--bar-bg); border-bottom: 1px solid var(--color-border); padding: 0 var(--sp-6); }
  .control-header { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-3) 0; }
  .control-title { font-size: var(--fs-xs); color: var(--color-subtext); }
  .control-badge { font-size: var(--fs-xs); font-weight: 600; }
  .badge-encoding { color: var(--color-accent); }
  .control-empty { margin: 0; padding: var(--sp-3) 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .progress-block { flex: 1 1 320px; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3) 0; }
  .progress-meta { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); }
  .progress-filename { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); }
  .progress-pos { flex-shrink: 0; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); }
  .progress-bar-wrap { height: 4px; overflow: hidden; border-radius: var(--radius-full); background: var(--color-track); }
  .progress-bar { height: 100%; border-radius: var(--radius-full); background: var(--color-accent-fill); transition: width calc(0.5s * var(--motion-scale, 1)) ease; }
  .progress-stats { display: flex; flex-wrap: wrap; gap: var(--sp-6); }
  .prog-stat { display: flex; align-items: baseline; gap: var(--sp-2); }
  .prog-stat-label { font-size: var(--fs-2xs); color: var(--color-subtext); }
  .prog-stat-val { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .paused-badge { display: inline-flex; align-items: center; gap: var(--sp-2); width: fit-content; font-size: var(--fs-xs); font-weight: 600; color: var(--color-warning); }
  .control-btns { display: flex; flex-wrap: wrap; gap: var(--sp-3); margin-left: auto; padding: var(--sp-3) 0; }
</style>
