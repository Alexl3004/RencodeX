<script lang="ts">
  import type { AppFile } from "$lib/stores/types";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { explainError, summarizeFfmpegError } from "$lib/stores/encoding/errorExplain";
  import { draggable } from "$lib/actions/draggable";
  import { X, CircleX, Copy, Check, RotateCcw } from "@lucide/svelte";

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

  // ── Contenu ──────────────────────────────────────────────────────────────
  // Les retours chariot de la progression FFmpeg deviennent de vrais sauts de ligne.
  let raw = $derived((file.error_msg ?? "").replace(/\r\n?/g, "\n").trim());
  let summary = $derived(summarizeFfmpegError(raw));
  let explained = $derived(summary ? explainError(summary) : null);
  let canRetry = $derived(
    file.status === "error" && file.error_msg !== undefined && !encoder.encoding,
  );
  let copied = $state(false);

  async function copyError() {
    try {
      await navigator.clipboard.writeText(raw || summary);
      copied = true;
      setTimeout(() => (copied = false), 1200);
    } catch {
      // presse-papiers indisponible — ignoré silencieusement
    }
  }

  function retry() {
    onclose();
    encoder.retryFailed([file.path]);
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

<div
  bind:this={panelEl}
  class="win"
  style="left:{panelStyle.left}px; top:{panelStyle.top}px;"
  role="dialog"
  aria-modal="true"
  aria-label="Erreur FFmpeg {file.filename}"
  data-surface="modal"
  use:draggable={{
    handle: ".titlebar",
    ignoreFrom: "button",
    resizable: { minWidth: 340, minHeight: 160 },
  }}
>
  <div class="titlebar">
    <div class="titlebar-left">
      <div class="win-icon"><CircleX class="w-3.5 h-3.5 text-danger" /></div>
      <span class="win-title" title={file.filename}>Erreur FFmpeg — {file.filename}</span>
    </div>
    <button class="win-btn win-btn--close" onclick={onclose} aria-label="Fermer">
      <X class="w-3.5 h-3.5" />
    </button>
  </div>

  <div class="win-body">
    {#if explained?.hint}
      <div class="cause">
        <strong>{explained.message}</strong>
        <span>→ {explained.hint}</span>
      </div>
    {/if}
    {#if raw}
      <pre class="err">{raw}</pre>
    {:else}
      <p class="state-msg">Aucun message FFmpeg n'a été capturé pour ce fichier.</p>
    {/if}
  </div>

  <div class="actions">
    <span class="hint">Sortie stderr de FFmpeg</span>
    <div class="actions-right">
      <button type="button" class="act-btn" onclick={copyError} disabled={!raw && !summary}>
        {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier{/if}
      </button>
      <button
        type="button"
        class="act-btn act-btn--primary"
        onclick={retry}
        disabled={!canRetry}
        title={encoder.encoding ? "Indisponible pendant un encodage" : "Relancer l'encodage de ce fichier"}
      >
        <RotateCcw class="w-3 h-3" /> Réessayer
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
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6), 0 0 0 0.5px rgba(255, 255, 255, 0.04);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: err-in calc(0.12s * var(--motion-scale, 1)) cubic-bezier(0.2, 0, 0, 1.3) backwards;
  }
  @keyframes err-in {
    /* Opacité uniquement : un `transform` entrerait en conflit avec le draggable. */
    from { opacity: 0; }
    to   { opacity: 1; }
  }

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
  .titlebar-left { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
  .win-icon {
    width: var(--modal-icon-size);
    height: var(--modal-icon-size);
    border-radius: var(--radius-xs);
    background: color-mix(in srgb, var(--color-danger) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-danger) 28%, transparent);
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
  .cause {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-danger) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-danger) 30%, transparent);
    color: var(--color-danger);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    line-height: 1.4;
  }
  .err {
    margin: 0;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--color-text);
    white-space: pre-wrap;
    word-break: break-all;
    user-select: text;
    cursor: text;
    flex: 1;
    min-height: 0;
    overflow: auto;
  }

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
  .act-btn--primary {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }
  .act-btn--primary:hover:not(:disabled) { opacity: 0.85; color: var(--color-on-accent); }
</style>
