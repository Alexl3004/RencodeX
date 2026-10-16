<script lang="ts">
  import { Zap, Pause, Play, Square, SkipForward } from "@lucide/svelte";
  import { fmtSecs } from "./botModel";
  import type { BotConnection } from "./botConnection.svelte";

  let { conn }: { conn: BotConnection } = $props();

  const progress = $derived(conn.progress);
  const disabled = $derived(!conn.encoding || !!conn.actionBusy);
</script>

<div class="control-panel">
  <div class="control-header">
    <Zap class="w-3.5 h-3.5" style="color: var(--color-accent)" />
    <span class="control-title">Contrôle encodage</span>
    <span class="control-badge badge-encoding">EN COURS</span>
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
          <Pause class="w-3 h-3" />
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
      <button onclick={() => conn.doAction("pause")} {disabled} class="ctrl-btn ctrl-btn--secondary" title="Mettre en pause">
        <Pause class="w-3.5 h-3.5" />
        Pause
        {#if conn.actionBusy === "pause"}<l-ring size="10" stroke="1.5" color="currentColor"></l-ring>{/if}
      </button>
    {:else}
      <button onclick={() => conn.doAction("resume")} {disabled} class="ctrl-btn ctrl-btn--success" title="Reprendre">
        <Play class="w-3.5 h-3.5" />
        Reprendre
        {#if conn.actionBusy === "resume"}<l-ring size="10" stroke="1.5" color="currentColor"></l-ring>{/if}
      </button>
    {/if}

    <button onclick={() => conn.doAction("skip")} {disabled} class="ctrl-btn ctrl-btn--secondary" title="Passer au fichier suivant">
      <SkipForward class="w-3.5 h-3.5" />
      Suivant
      {#if conn.actionBusy === "skip"}<l-ring size="10" stroke="1.5" color="currentColor"></l-ring>{/if}
    </button>

    <button onclick={() => conn.doAction("cancel")} {disabled} class="ctrl-btn ctrl-btn--danger" title="Annuler l'encodage">
      <Square class="w-3.5 h-3.5" />
      Annuler
      {#if conn.actionBusy === "cancel"}<l-ring size="10" stroke="1.5" color="currentColor"></l-ring>{/if}
    </button>
  </div>
</div>
