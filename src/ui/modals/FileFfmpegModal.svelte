<script lang="ts">
  import type { AppFile } from "$lib/stores/types";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { draggable } from "$lib/actions/draggable";
  import { onMount } from "svelte";
  import {
    X,
    Terminal,
    Copy,
    Check,
    RefreshCw,
    WrapText,
    AlertTriangle,
  } from "@lucide/svelte";

  type Props = {
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
  };

  let { file, position, onclose }: Props = $props();

  // ── Positionnement automatique (identique aux autres modales) ───────────
  let panelEl = $state<HTMLDivElement | null>(null);

  let panelStyle = $derived.by(() => {
    if (!panelEl) return { left: position.x, top: position.y };
    const rect = panelEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = position.x;
    let top = position.y;

    if (left + rect.width > vw - 12) left = vw - rect.width - 12;
    if (left < 12) left = 12;
    if (top + rect.height > vh - 12) top = vh - rect.height - 12;
    if (top < 12) top = 12;

    return { left, top };
  });

  // ── Chargement de la commande ────────────────────────────────────────────
  let loading = $state(true);
  let error = $state<string | null>(null);
  let command = $state("");
  let multiline = $state("");
  let warning = $state<string | null>(null);
  let showMultiline = $state(true);
  let copied = $state(false);

  async function load() {
    loading = true;
    error = null;
    try {
      const res = await encoder.previewFfmpegCommand(file);
      command = res.command;
      multiline = res.multiline;
      warning = res.warning;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  onMount(load);

  let displayed = $derived(showMultiline ? multiline : command);

  async function copyCommand() {
    try {
      // On copie toujours la version sur une seule ligne (collable telle quelle).
      await navigator.clipboard.writeText(command);
      copied = true;
      setTimeout(() => (copied = false), 1200);
    } catch {
      // presse-papiers indisponible — ignoré silencieusement
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") onclose();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<!-- Overlay transparent pour fermer au clic en dehors -->
<div
  class="backdrop"
  role="presentation"
  onclick={onclose}
  oncontextmenu={(e) => { e.preventDefault(); onclose(); }}
></div>

<!-- Panneau -->
<div
  bind:this={panelEl}
  class="win"
  style="left:{panelStyle.left}px; top:{panelStyle.top}px;"
  role="dialog"
  aria-modal="true"
  aria-label="Commande FFmpeg {file.filename}"
  data-surface="modal"
  use:draggable={{
    handle: ".titlebar",
    ignoreFrom: "button",
    resizable: { minWidth: 340, minHeight: 160 },
  }}
>
  <!-- Barre de titre -->
  <div class="titlebar">
    <div class="titlebar-left">
      <div class="win-icon"><Terminal class="w-3.5 h-3.5 text-accent" /></div>
      <span class="win-title" title={file.filename}>Commande FFmpeg — {file.filename}</span>
    </div>
    <button class="win-btn win-btn--close" onclick={onclose} aria-label="Fermer">
      <X class="w-3.5 h-3.5" />
    </button>
  </div>

  <!-- Corps -->
  <div class="win-body">
    {#if loading}
      <p class="state-msg">Génération de la commande…</p>
    {:else if error}
      <div class="notice notice--error">
        <AlertTriangle class="w-3.5 h-3.5 shrink-0" />
        <span>{error}</span>
      </div>
    {:else}
      {#if warning}
        <div class="notice notice--warn">
          <AlertTriangle class="w-3.5 h-3.5 shrink-0" />
          <span>{warning}</span>
        </div>
      {/if}
      <pre class="cmd" class:cmd--wrap={!showMultiline}>{displayed}</pre>
    {/if}
  </div>

  <!-- Barre d'actions -->
  <div class="actions">
    <span class="hint">D'après les réglages actuels</span>
    <div class="actions-right">
      <button
        type="button"
        class="act-btn"
        class:act-btn--on={showMultiline}
        onclick={() => (showMultiline = !showMultiline)}
        title="Une option par ligne / ligne unique"
        aria-pressed={showMultiline}
      >
        <WrapText class="w-3 h-3" /> Multi-ligne
      </button>
      <button type="button" class="act-btn" onclick={load} title="Régénérer avec les réglages actuels">
        <RefreshCw class="w-3 h-3" /> Actualiser
      </button>
      <button
        type="button"
        class="act-btn act-btn--primary"
        onclick={copyCommand}
        disabled={loading || !!error}
        title="Copier la commande sur une seule ligne"
      >
        {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier{/if}
      </button>
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 9968;
    background: transparent;
  }

  /* ── Fenêtre ─────────────────────────────────────────────────────── */
  .win {
    position: fixed;
    z-index: 9969;
    width: 480px;
    max-width: 92vw;
    height: 300px;
    max-height: 82vh;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: ffmpeg-in calc(0.12s * var(--motion-scale, 1)) cubic-bezier(0.2, 0, 0, 1.3) backwards;
  }
  @keyframes ffmpeg-in {
    /* Opacité uniquement : toute animation de `transform`/`scale`/`translate` peut
       entrer en conflit avec le déplacement/redimensionnement (draggable). */
    from { opacity: 0; }
    to   { opacity: 1; }
  }

  /* ── Barre de titre ───────────────────────────────────────────────── */
  .titlebar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    height: var(--modal-titlebar-h);
    padding: 0 5px 0 10px;
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
    user-select: none;
    cursor: grab;
  }
  .titlebar:active { cursor: grabbing; }
  .titlebar-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }
  .win-icon {
    width: var(--modal-icon-size);
    height: var(--modal-icon-size);
    border-radius: var(--radius-xs);
    background: color-mix(in srgb, var(--color-accent) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 28%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .win-title {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .win-btn {
    width: var(--modal-close-size);
    height: var(--modal-close-size);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
    border-radius: var(--radius-xs);
    flex-shrink: 0;
  }
  .win-btn:hover { background: var(--color-panel2); color: var(--color-text); }
  .win-btn--close:hover { background: var(--color-close); color: var(--color-on-danger); }

  /* ── Corps ────────────────────────────────────────────────────────── */
  .win-body {
    flex: 1;
    min-height: 0;
    padding: 8px 10px;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
    scrollbar-width: thin;
    scrollbar-color: var(--color-border) transparent;
  }
  .state-msg {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    opacity: 0.7;
    text-align: center;
    padding: 12px 0;
  }
  .cmd {
    margin: 0;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--color-text);
    white-space: pre;
    user-select: text;
    cursor: text;
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  .cmd--wrap {
    white-space: pre-wrap;
    word-break: break-all;
  }

  .notice {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    line-height: 1.4;
  }
  .notice--warn {
    background: color-mix(in srgb, var(--color-warning) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning) 30%, transparent);
    color: var(--color-warning);
  }
  .notice--error {
    background: color-mix(in srgb, var(--color-danger) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-danger) 30%, transparent);
    color: var(--color-danger);
  }

  /* ── Barre d'actions ──────────────────────────────────────────────── */
  .actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 5px 10px;
    border-top: 1px solid var(--color-border);
    background: var(--color-surface);
    flex-shrink: 0;
  }
  .hint {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
    opacity: 0.7;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .actions-right { display: flex; align-items: center; gap: 6px; }
  .act-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition: all calc(0.1s * var(--motion-scale, 1));
    white-space: nowrap;
  }
  .act-btn:hover:not(:disabled) { border-color: var(--color-accent); color: var(--color-accent); }
  .act-btn:disabled { opacity: 0.4; cursor: not-allowed; }
  .act-btn--on {
    border-color: color-mix(in srgb, var(--color-accent) 45%, transparent);
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
  }
  .act-btn--primary {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }
  .act-btn--primary:hover:not(:disabled) { opacity: 0.85; color: var(--color-on-accent); }
</style>