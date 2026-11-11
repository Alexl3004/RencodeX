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
