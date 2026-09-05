<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import type { AppFile } from "$lib/stores/types";
  import { X, Image, RefreshCw } from "@lucide/svelte";

  type Props = {
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
  };

  let { file, position, onclose }: Props = $props();

  let popoverEl = $state<HTMLDivElement | null>(null);

  // ── Thumbnail state ──────────────────────────────────────────────────────
  let thumbB64    = $state<string | null>(null);
  let thumbLoading = $state(false);
  let thumbError   = $state(false);

  /** Timestamp à 20 % de la durée, plafonné à 30 s, minimum 1 s */
  function calcTimestamp(durSecs: number): string {
    const t = Math.max(1, Math.min(30, Math.floor(durSecs * 0.20)));
    const h = Math.floor(t / 3600).toString().padStart(2, "0");
    const m = Math.floor((t % 3600) / 60).toString().padStart(2, "0");
    const s = (t % 60).toString().padStart(2, "0");
    return `${h}:${m}:${s}`;
  }

  async function loadThumb() {
    thumbB64    = null;
    thumbError  = false;
    thumbLoading = true;
    const ts = calcTimestamp(file.duration_secs ?? 60);
    try {
      thumbB64 = await invoke<string>("generate_thumbnail", {
        path: file.path,
        timestamp: ts,
      });
    } catch {
      thumbError = true;
    } finally {
      thumbLoading = false;
    }
  }

  // Chargement automatique à l'ouverture
  $effect(() => {
    void file.path; // dépendance réactive
    loadThumb();
  });

  // ── Positionnement automatique ───────────────────────────────────────────
  let popoverStyle = $derived.by(() => {
    if (!popoverEl) return { left: position.x, top: position.y + 8 };
    const rect = popoverEl.getBoundingClientRect();
    const vw   = window.innerWidth;
    const vh   = window.innerHeight;

    let left = position.x;
    let top  = position.y + 8;

    if (left + rect.width  > vw - 12) left = vw - rect.width - 12;
    if (left < 12) left = 12;
    if (top  + rect.height > vh - 12) top  = position.y - rect.height - 8;
    if (top  < 12) top  = 12;

    return { left, top };
  });

  let initFilename = $derived(file.path.split(/[\\/]/).pop() ?? file.filename);
</script>

<svelte:window
  onkeydown={(e) => { if (e.key === "Escape") onclose(); }}
/>

<!-- Overlay -->
<div
  class="backdrop"
  role="presentation"
  onclick={onclose}
  oncontextmenu={(e) => { e.preventDefault(); onclose(); }}
></div>

<!-- Popover -->
<div
  bind:this={popoverEl}
  class="popover"
  style="left:{popoverStyle.left}px; top:{popoverStyle.top}px;"
  role="dialog"
  aria-modal="true"
  aria-label="Aperçu {initFilename}"
>
  <!-- Header -->
  <div class="popover-header">
    <div class="header-left">
      <div class="file-icon">
        <Image class="w-4 h-4" style="color: var(--color-accent);" />
      </div>
      <span class="header-name" title={initFilename}>{initFilename}</span>
    </div>
    <div class="header-actions">
      <button
        class="action-btn"
        onclick={loadThumb}
        disabled={thumbLoading}
        title="Régénérer l'aperçu"
        aria-label="Régénérer"
      >
        <RefreshCw class="w-3.5 h-3.5 {thumbLoading ? 'spin' : ''}" />
      </button>
      <button class="close-btn" onclick={onclose} aria-label="Fermer">
        <X class="w-4 h-4" />
      </button>
    </div>
  </div>

  <!-- Body -->
  <div class="popover-body">
    {#if thumbLoading}
      <div class="thumb-placeholder">
        <Image class="w-6 h-6" style="color: var(--color-subtext2); opacity:0.3;" />
        <span class="thumb-hint">Génération de l'aperçu…</span>
      </div>
    {:else if thumbB64}
      <img
        class="thumb-img"
        src="data:image/jpeg;base64,{thumbB64}"
        alt="Aperçu {initFilename}"
        draggable="false"
      />
      <div class="thumb-footer">
        <span class="thumb-ts">
          @ {calcTimestamp(file.duration_secs ?? 60)}
        </span>
      </div>
    {:else if thumbError}
      <div class="thumb-placeholder thumb-placeholder--error">
        <Image class="w-6 h-6" style="color: var(--color-subtext2); opacity:0.25;" />
        <span class="thumb-hint">Aperçu indisponible</span>
        <button class="retry-btn" onclick={loadThumb}>Réessayer</button>
      </div>
    {/if}
  </div>
</div>

<style>
  /* Overlay */
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 9998;
    background: transparent;
  }

  /* Popover */
  .popover {
    position: fixed;
    z-index: 9999;
    width: 500px;
    max-width: 92vw;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.55);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  /* Header */
  .popover-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
    flex-shrink: 0;
  }
  .header-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .file-icon {
    width: 26px;
    height: 26px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 25%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .header-name {
    font-family: "Geist Mono", monospace;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 340px;
  }
  .header-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }
  .action-btn,
  .close-btn {
    width: 26px;
    height: 26px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-xs);
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition: background 0.1s, color 0.1s, border-color 0.1s;
  }
  .action-btn:hover:not(:disabled),
  .close-btn:hover {
    background: var(--color-panel2);
    border-color: var(--color-border);
    color: var(--color-text);
  }
  .action-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  /* Spin animation on refresh button */
  :global(.spin) {
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  /* Body */
  .popover-body {
    display: flex;
    flex-direction: column;
  }

  /* Image */
  .thumb-img {
    display: block;
    width: 100%;
    height: auto;
    max-height: 300px;
    object-fit: contain;
    background: #000;
  }
  .thumb-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    padding: 5px 10px;
    border-top: 1px solid var(--color-border);
    background: var(--color-surface);
  }
  .thumb-ts {
    font-family: "Geist Mono", monospace;
    font-size: 9px;
    color: var(--color-subtext2);
    letter-spacing: 0.08em;
  }

  /* Placeholder */
  .thumb-placeholder {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 48px 24px;
  }
  .thumb-hint {
    font-family: "Geist Mono", monospace;
    font-size: 9px;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--color-subtext2);
    opacity: 0.6;
    animation: pulse 1.4s ease-in-out infinite;
  }
  .thumb-placeholder--error .thumb-hint {
    animation: none;
    opacity: 0.5;
  }
  @keyframes pulse {
    0%, 100% { opacity: 0.35; }
    50%       { opacity: 0.8;  }
  }
  .retry-btn {
    margin-top: 4px;
    font-family: "Geist Mono", monospace;
    font-size: 9px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    padding: 3px 10px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    cursor: pointer;
    transition: border-color 0.1s, color 0.1s;
  }
  .retry-btn:hover {
    border-color: var(--color-accent);
    color: var(--color-accent);
  }
</style>