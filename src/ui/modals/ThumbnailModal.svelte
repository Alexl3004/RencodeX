<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import type { AppFile } from "$lib/stores/types";
  import { X, Image, RefreshCw, Maximize2, Minimize2, Minus } from "@lucide/svelte";

  type Props = {
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
    /**
     * Chemin du fichier encodé.
     * - Fourni  → slider SOURCE vs ENCODÉ sur la même frame (avant/après encodage).
     * - Absent  → aperçu simple de la source, pas de slider.
     */
    outputPath?: string;
  };

  let { file, position, onclose, outputPath }: Props = $props();

  // ── État de la fenêtre ───────────────────────────────────────────────────
  const MIN_W = 520;
  const MIN_H = 380;
  const DEFAULT_W = 720;
  const DEFAULT_H = 520;

  let winEl = $state<HTMLDivElement | null>(null);
  let isMaximized = $state(false);
  let isMinimized = $state(false);

  function initRect() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(DEFAULT_W, vw - 40);
    const h = Math.min(DEFAULT_H, vh - 40);
    let x = position.x - w / 2;
    let y = position.y - 20;
    x = Math.max(20, Math.min(x, vw - w - 20));
    y = Math.max(20, Math.min(y, vh - h - 20));
    return { x, y, w, h };
  }

  let rect = $state(initRect());
  // Initialisé via initRect() pour éviter le warning state_referenced_locally de Svelte 5.
  let savedRect = $state(initRect());

  // ── Miniatures ───────────────────────────────────────────────────────────
  /**
   * Calcule les timestamps à capturer en fonction de la durée.
   * - < 2 min   → 1 frame  (20%)
   * - 2–10 min  → 3 frames (20%, 50%, 80%)
   * - 10–30 min → 5 frames (10%, 25%, 50%, 75%, 90%)
   * - > 30 min  → 7 frames
   */
  function calcTimestamps(durSecs: number): string[] {
    function fmt(s: number) {
      s = Math.round(s);
      const h = Math.floor(s / 3600).toString().padStart(2, "0");
      const m = Math.floor((s % 3600) / 60).toString().padStart(2, "0");
      const sec = (s % 60).toString().padStart(2, "0");
      return `${h}:${m}:${sec}`;
    }
    const d = durSecs;
    if (d < 120)  return [fmt(d * 0.20)];
    if (d < 600)  return [fmt(d * 0.20), fmt(d * 0.50), fmt(d * 0.80)];
    if (d < 1800) return [fmt(d * 0.10), fmt(d * 0.25), fmt(d * 0.50), fmt(d * 0.75), fmt(d * 0.90)];
    return [
      fmt(d * 0.08), fmt(d * 0.22), fmt(d * 0.38),
      fmt(d * 0.54), fmt(d * 0.70), fmt(d * 0.85), fmt(d * 0.95),
    ];
  }

  // Chaque frame a un thumbnail source + un thumbnail encodé (null si pas d'outputPath).
  type ThumbEntry = {
    ts: string;
    src:  { b64: string | null; loading: boolean; error: boolean };
    enc:  { b64: string | null; loading: boolean; error: boolean } | null;
  };

  let thumbs   = $state<ThumbEntry[]>([]);
  let activeIdx = $state(0);

  // Slider avant/après (source vs encodé)
  let sliderPct      = $state(50);
  let isDraggingSlider = $state(false);
  let compareAreaEl  = $state<HTMLDivElement | null>(null);

  // true uniquement quand outputPath est fourni
  let hasOutput = $derived(!!outputPath);

  async function loadAllThumbs() {
    const ts  = calcTimestamps(file.duration_secs ?? 60);
    const out = outputPath; // snapshot local pour éviter les changements en cours de chargement

    // Initialiser toutes les entries en "loading"
    thumbs = ts.map((t) => ({
      ts: t,
      src: { b64: null, loading: true,  error: false },
      enc: out ? { b64: null, loading: true, error: false } : null,
    }));
    activeIdx = 0;
    sliderPct = 50;

    for (let i = 0; i < ts.length; i++) {
      // Thumbnail SOURCE
      try {
        const b64 = await invoke<string>("generate_thumbnail", { path: file.path, timestamp: ts[i] });
        thumbs[i] = { ...thumbs[i], src: { b64, loading: false, error: false } };
      } catch {
        thumbs[i] = { ...thumbs[i], src: { b64: null, loading: false, error: true } };
      }

      // Thumbnail ENCODÉ (même timestamp exact)
      if (out) {
        try {
          const b64 = await invoke<string>("generate_thumbnail", { path: out, timestamp: ts[i] });
          thumbs[i] = { ...thumbs[i], enc: { b64, loading: false, error: false } };
        } catch {
          thumbs[i] = { ...thumbs[i], enc: { b64: null, loading: false, error: true } };
        }
      }
    }
  }

  $effect(() => {
    void file.path;
    void outputPath;
    void loadAllThumbs();
  });

  // ── Drag de la fenêtre ───────────────────────────────────────────────────
  let dragging  = $state(false);
  let dragStart = { mx: 0, my: 0, rx: 0, ry: 0 };

  function onTitleMousedown(e: MouseEvent) {
    if (isMaximized) return;
    if ((e.target as HTMLElement).closest(".win-btn")) return;
    dragging  = true;
    dragStart = { mx: e.clientX, my: e.clientY, rx: rect.x, ry: rect.y };
    e.preventDefault();
  }

  function onMousemove(e: MouseEvent) {
    if (dragging) {
      const dx = e.clientX - dragStart.mx;
      const dy = e.clientY - dragStart.my;
      rect.x = Math.max(0, Math.min(dragStart.rx + dx, window.innerWidth  - rect.w));
      rect.y = Math.max(0, Math.min(dragStart.ry + dy, window.innerHeight - 32));
    }
    if (resizing) {
      const dx = e.clientX - resizeStart.mx;
      const dy = e.clientY - resizeStart.my;
      if (resizeDir.includes("e")) rect.w = Math.max(MIN_W, resizeStart.rw + dx);
      if (resizeDir.includes("s")) rect.h = Math.max(MIN_H, resizeStart.rh + dy);
      if (resizeDir.includes("w")) {
        const nw = Math.max(MIN_W, resizeStart.rw - dx);
        rect.x   = resizeStart.rx + (resizeStart.rw - nw);
        rect.w   = nw;
      }
      if (resizeDir.includes("n")) {
        const nh = Math.max(MIN_H, resizeStart.rh - dy);
        rect.y   = resizeStart.ry + (resizeStart.rh - nh);
        rect.h   = nh;
      }
    }
    if (isDraggingSlider && compareAreaEl) {
      const r   = compareAreaEl.getBoundingClientRect();
      sliderPct = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
    }
  }

  function onMouseup() {
    dragging         = false;
    resizing         = false;
    isDraggingSlider = false;
  }

  // ── Resize ───────────────────────────────────────────────────────────────
  let resizing    = $state(false);
  let resizeDir   = "";
  let resizeStart = { mx: 0, my: 0, rx: 0, ry: 0, rw: 0, rh: 0 };

  function startResize(e: MouseEvent, dir: string) {
    if (isMaximized) return;
    resizing    = true;
    resizeDir   = dir;
    resizeStart = { mx: e.clientX, my: e.clientY, rx: rect.x, ry: rect.y, rw: rect.w, rh: rect.h };
    e.preventDefault();
    e.stopPropagation();
  }

  // ── Maximize / Minimize ──────────────────────────────────────────────────
  function toggleMaximize() {
    if (isMaximized) {
      rect        = { ...savedRect };
      isMaximized = false;
    } else {
      savedRect   = { ...rect };
      rect        = { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight };
      isMaximized = true;
    }
  }

  function toggleMinimize() { isMinimized = !isMinimized; }
  function onTitleDblclick() { toggleMaximize(); }

  // ── Dérivées ─────────────────────────────────────────────────────────────
  let initFilename = $derived(file.path.split(/[\\/]/).pop() ?? file.filename);
  let active       = $derived(thumbs[activeIdx] ?? null);
  let isAnyLoading = $derived(thumbs.some(t => t.src.loading || t.enc?.loading));

  let winStyle = $derived(
    isMaximized
      ? "left:0;top:0;width:100vw;height:100vh;border-radius:0;"
      : `left:${rect.x}px;top:${rect.y}px;width:${rect.w}px;height:${rect.h}px;`
  );
</script>

<svelte:window
  onkeydown={(e) => { if (e.key === "Escape") onclose(); }}
  onmousemove={onMousemove}
  onmouseup={onMouseup}
/>

<!-- Overlay pour capter les events drag/resize hors fenêtre -->
{#if dragging || resizing || isDraggingSlider}
  <div class="global-capture" role="presentation"></div>
{/if}

<!-- Fenêtre principale -->
<div
  bind:this={winEl}
  class="win {isMinimized ? 'win--minimized' : ''}"
  style={winStyle}
  role="dialog"
  aria-modal="true"
  aria-label="Aperçu {initFilename}"
>
  <!-- Poignées de resize -->
  {#if !isMaximized && !isMinimized}
    <div class="resize-handle resize-n"  onmousedown={(e) => startResize(e, "n")}  role="presentation"></div>
    <div class="resize-handle resize-s"  onmousedown={(e) => startResize(e, "s")}  role="presentation"></div>
    <div class="resize-handle resize-e"  onmousedown={(e) => startResize(e, "e")}  role="presentation"></div>
    <div class="resize-handle resize-w"  onmousedown={(e) => startResize(e, "w")}  role="presentation"></div>
    <div class="resize-handle resize-ne" onmousedown={(e) => startResize(e, "ne")} role="presentation"></div>
    <div class="resize-handle resize-nw" onmousedown={(e) => startResize(e, "nw")} role="presentation"></div>
    <div class="resize-handle resize-se" onmousedown={(e) => startResize(e, "se")} role="presentation"></div>
    <div class="resize-handle resize-sw" onmousedown={(e) => startResize(e, "sw")} role="presentation"></div>
  {/if}

  <!-- Barre de titre -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="titlebar"
    onmousedown={onTitleMousedown}
    ondblclick={onTitleDblclick}
    role="banner"
  >
    <div class="titlebar-left">
      <div class="win-icon"><Image class="w-3.5 h-3.5" style="color:var(--color-accent);" /></div>
      <span class="win-title" title={initFilename}>{initFilename}</span>
      {#if hasOutput}
        <span class="compare-badge">SOURCE vs ENCODÉ</span>
      {/if}
    </div>
    <div class="titlebar-controls">
      <button class="win-btn win-btn--reload" onclick={loadAllThumbs} title="Régénérer" aria-label="Régénérer">
        <RefreshCw class="w-3 h-3 {isAnyLoading ? 'spin' : ''}" />
      </button>
      <button class="win-btn win-btn--min" onclick={toggleMinimize} title={isMinimized ? "Restaurer" : "Réduire"} aria-label="Réduire">
        <Minus class="w-3 h-3" />
      </button>
      <button class="win-btn win-btn--max" onclick={toggleMaximize} title={isMaximized ? "Restaurer" : "Agrandir"} aria-label="Agrandir">
        {#if isMaximized}<Minimize2 class="w-3 h-3" />{:else}<Maximize2 class="w-3 h-3" />{/if}
      </button>
      <button class="win-btn win-btn--close" onclick={onclose} aria-label="Fermer">
        <X class="w-3.5 h-3.5" />
      </button>
    </div>
  </div>

  {#if !isMinimized}
    <div class="win-body">

      <!-- ── Zone image ─────────────────────────────────────────────── -->
      <div class="image-area">

        {#if !active || active.src.loading || (hasOutput && active.enc?.loading)}
          <!-- Chargement -->
          <div class="placeholder">
            <Image class="w-8 h-8" style="color:var(--color-subtext2);opacity:0.2;" />
            <span class="placeholder-hint">Génération des aperçus…</span>
          </div>

        {:else if active.src.error}
          <!-- Erreur source -->
          <div class="placeholder placeholder--error">
            <Image class="w-8 h-8" style="color:var(--color-subtext2);opacity:0.15;" />
            <span class="placeholder-hint">Aperçu indisponible</span>
            <button class="retry-btn" onclick={loadAllThumbs}>Réessayer</button>
          </div>

        {:else if hasOutput && active.src.b64 && active.enc?.b64}
          <!-- ── Slider SOURCE vs ENCODÉ (même frame, même timestamp) ── -->
          <div
            bind:this={compareAreaEl}
            class="compare-area"
            onmousedown={() => { isDraggingSlider = true; }}
            role="slider"
            aria-label="Curseur avant/après"
            aria-valuenow={Math.round(sliderPct)}
            aria-valuemin={0}
            aria-valuemax={100}
            tabindex="0"
          >
            <!-- ENCODÉ plein (droite) -->
            <img
              class="compare-img compare-img--after"
              src="data:image/jpeg;base64,{active.enc.b64}"
              alt="Encodé @ {active.ts}"
              draggable="false"
            />
            <!-- SOURCE clippé (gauche) -->
            <div class="compare-clip" style="width:{sliderPct}%;">
              <img
                class="compare-img compare-img--before"
                src="data:image/jpeg;base64,{active.src.b64}"
                alt="Source @ {active.ts}"
                draggable="false"
              />
            </div>
            <!-- Ligne + poignée slider -->
            <div class="compare-slider" style="left:{sliderPct}%;">
              <div class="slider-line"></div>
              <div class="slider-handle">
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                  <circle cx="10" cy="10" r="9" fill="var(--color-accent)" stroke="var(--color-panel)" stroke-width="1.5"/>
                  <path d="M6 10l-3 0M14 10l3 0M6 10l2-2M6 10l2 2M14 10l-2-2M14 10l-2 2" stroke="white" stroke-width="1.5" stroke-linecap="round"/>
                </svg>
              </div>
            </div>
            <!-- Labels -->
            <div class="compare-label compare-label--before" style="opacity:{sliderPct > 12 ? 1 : 0}">
              <span>SOURCE</span>
              <span class="compare-ts">@ {active.ts}</span>
            </div>
            <div class="compare-label compare-label--after" style="opacity:{sliderPct < 88 ? 1 : 0}">
              <span>ENCODÉ</span>
              <span class="compare-ts">@ {active.ts}</span>
            </div>
          </div>

        {:else if hasOutput && active.enc?.error}
          <!-- Encodé indisponible : on affiche la source seule avec un avertissement -->
          <img class="single-img" src="data:image/jpeg;base64,{active.src.b64}" alt="Source @ {active.ts}" draggable="false" />
          <div class="single-ts enc-error">⚠ Fichier encodé introuvable @ {active.ts}</div>

        {:else}
          <!-- ── Aperçu simple (pas d'outputPath) ── -->
          <img
            class="single-img"
            src="data:image/jpeg;base64,{active.src.b64}"
            alt="Aperçu @ {active.ts}"
            draggable="false"
          />
          <div class="single-ts">@ {active.ts}</div>
        {/if}
      </div>

      <!-- ── Filmstrip ───────────────────────────────────────────────── -->
      {#if thumbs.length > 1}
        <div class="filmstrip">
          <div class="filmstrip-label">
            {thumbs.length} captures · {Math.round(file.duration_secs ?? 0)}s
            {#if hasOutput}
              <span class="compare-hint">· Glissez le curseur pour comparer</span>
            {/if}
          </div>
          <div class="filmstrip-row">
            {#each thumbs as thumb, i}
              <button
                class="strip-item {activeIdx === i ? 'strip-item--active' : ''}"
                onclick={() => { activeIdx = i; sliderPct = 50; }}
                title="@ {thumb.ts}"
                aria-label="Frame @ {thumb.ts}"
              >
                {#if thumb.src.loading}
                  <div class="strip-loading">
                    <RefreshCw class="w-3 h-3 spin" style="color:var(--color-subtext2);" />
                  </div>
                {:else if thumb.src.b64}
                  <img src="data:image/jpeg;base64,{thumb.src.b64}" alt="@ {thumb.ts}" draggable="false" />
                {:else}
                  <div class="strip-error">?</div>
                {/if}
                <span class="strip-ts">{thumb.ts}</span>
                {#if activeIdx === i}
                  <span class="strip-badge strip-badge--main">▶</span>
                {/if}
                <!-- Badge de chargement de l'encodé -->
                {#if hasOutput && thumb.enc?.loading}
                  <span class="strip-badge strip-badge--enc">⟳</span>
                {:else if hasOutput && thumb.enc?.b64}
                  <span class="strip-badge strip-badge--enc">✓</span>
                {:else if hasOutput && thumb.enc?.error}
                  <span class="strip-badge strip-badge--enc-err">✕</span>
                {/if}
              </button>
            {/each}
          </div>
        </div>
      {:else if thumbs.length === 1}
        <div class="single-footer">
          <span class="single-footer-ts">@ {thumbs[0]?.ts ?? ""}</span>
        </div>
      {/if}

    </div>
  {/if}
</div>

<style>
  /* ── Capture globale drag ─────────────────────────────────────────── */
  .global-capture {
    position: fixed;
    inset: 0;
    z-index: 10000;
    cursor: inherit;
    user-select: none;
  }

  /* ── Fenêtre ─────────────────────────────────────────────────────── */
  .win {
    position: fixed;
    z-index: 9999;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.7), 0 0 0 0.5px rgba(255,255,255,0.04);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    min-width: 300px;
    min-height: 42px;
    transition: border-radius calc(0.15s * var(--motion-scale, 1));
  }
  .win--minimized {
    overflow: hidden;
  }

  /* ── Poignées resize ─────────────────────────────────────────────── */
  .resize-handle { position: absolute; z-index: 10; }
  .resize-n  { top: 0;    left: 6px;  right: 6px;  height: 5px; cursor: n-resize; }
  .resize-s  { bottom: 0; left: 6px;  right: 6px;  height: 5px; cursor: s-resize; }
  .resize-e  { right: 0;  top: 6px;   bottom: 6px; width: 5px;  cursor: e-resize; }
  .resize-w  { left: 0;   top: 6px;   bottom: 6px; width: 5px;  cursor: w-resize; }
  .resize-ne { top: 0; right: 0;   width: 10px; height: 10px; cursor: ne-resize; }
  .resize-nw { top: 0; left: 0;    width: 10px; height: 10px; cursor: nw-resize; }
  .resize-se { bottom: 0; right: 0; width: 10px; height: 10px; cursor: se-resize; }
  .resize-sw { bottom: 0; left: 0;  width: 10px; height: 10px; cursor: sw-resize; }

  /* ── Barre de titre ───────────────────────────────────────────────── */
  .titlebar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    height: 34px;
    padding: 0 4px 0 10px;
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
    user-select: none;
    cursor: default;
  }
  .titlebar-left {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    flex: 1;
  }
  .win-icon {
    width: 22px;
    height: 22px;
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
  .titlebar-controls {
    display: flex;
    align-items: center;
    gap: 1px;
    flex-shrink: 0;
  }
  .win-btn {
    width: 34px;
    height: 34px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
    border-radius: 0;
  }
  .win-btn--reload { border-radius: var(--radius-xs); width: 28px; margin-right: 4px; }
  .win-btn:hover:not(:disabled) { background: var(--color-panel2); color: var(--color-text); }
  .win-btn--close:hover { background: #c42b1c; color: #fff; }
  .win-btn--max:hover  { background: color-mix(in srgb, var(--color-accent) 25%, transparent); color: var(--color-accent); }
  .win-btn--min:hover  { background: var(--color-panel2); color: var(--color-text); }
  :global(.spin) { animation: spin 0.8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }

  /* ── Corps ────────────────────────────────────────────────────────── */
  .win-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    min-height: 0;
  }

  /* ── Zone image ───────────────────────────────────────────────────── */
  .image-area {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #0a0a0a;
    position: relative;
    overflow: hidden;
    min-height: 0;
  }

  /* Image simple */
  .single-img {
    display: block;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    user-select: none;
  }
  .single-ts {
    position: absolute;
    bottom: 8px;
    right: 10px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: rgba(255,255,255,0.45);
    letter-spacing: 0.08em;
    pointer-events: none;
  }

  /* ── Comparaison avant/après ──────────────────────────────────────── */
  .compare-area {
    position: absolute;
    inset: 0;
    overflow: hidden;
    cursor: col-resize;
    user-select: none;
  }
  .compare-img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    pointer-events: none;
    user-select: none;
  }
  .compare-img--before {
    z-index: 2;
  }
  .compare-img--after {
    z-index: 1;
  }
  .compare-clip {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    overflow: hidden;
    z-index: 2;
  }
  .compare-clip .compare-img--before {
    position: absolute;
    inset: 0;
    width: 100vw; /* force full width inside clip */
    max-width: none;
    height: 100%;
  }
  .compare-slider {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 5;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    pointer-events: none;
  }
  .slider-line {
    width: 2px;
    flex: 1;
    background: var(--color-accent);
  }
  .slider-handle {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    filter: drop-shadow(0 2px 6px rgba(0,0,0,0.6));
  }
  .compare-label {
    position: absolute;
    top: 10px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    pointer-events: none;
    transition: opacity calc(0.2s * var(--motion-scale, 1));
  }
  .compare-label--before { left: 10px; }
  .compare-label--after  { right: 10px; }
  .compare-label span:first-child {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    letter-spacing: 0.12em;
    color: var(--color-on-accent);
    background: var(--color-accent);
    padding: 1px 7px;
    border-radius: 3px;
  }
  .compare-ts {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: rgba(255,255,255,0.55);
    letter-spacing: 0.06em;
  }

  /* ── Placeholder / erreur ─────────────────────────────────────────── */
  .placeholder {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 40px;
    width: 100%;
    height: 100%;
  }
  .placeholder-hint {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    opacity: 0.5;
    animation: pulse 1.4s ease-in-out infinite;
  }
  .placeholder--error .placeholder-hint { animation: none; }
  @keyframes pulse {
    0%, 100% { opacity: 0.3; }
    50%       { opacity: 0.7; }
  }
  .retry-btn {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    padding: 4px 12px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    cursor: pointer;
    transition: border-color calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .retry-btn:hover { border-color: var(--color-accent); color: var(--color-accent); }

  /* ── Filmstrip ────────────────────────────────────────────────────── */
  .filmstrip {
    flex-shrink: 0;
    background: var(--color-surface);
    border-top: 1px solid var(--color-border);
    padding: 6px 10px 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .filmstrip-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    opacity: 0.6;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .compare-hint { color: var(--color-accent); opacity: 1; }
  .filmstrip-row {
    display: flex;
    gap: 6px;
    overflow-x: auto;
    padding-bottom: 2px;
  }
  .filmstrip-row::-webkit-scrollbar { height: 3px; }
  .filmstrip-row::-webkit-scrollbar-track { background: transparent; }
  .filmstrip-row::-webkit-scrollbar-thumb { background: var(--color-border); border-radius: 2px; }

  .strip-item {
    flex-shrink: 0;
    width: 80px;
    height: 52px;
    border-radius: var(--radius-xs);
    border: 1.5px solid transparent;
    background: var(--color-panel2);
    overflow: hidden;
    cursor: pointer;
    position: relative;
    transition: border-color calc(0.1s * var(--motion-scale, 1)), transform calc(0.1s * var(--motion-scale, 1));
    padding: 0;
  }
  .strip-item:hover { border-color: var(--color-subtext); transform: scale(1.04); }
  .strip-item--active { border-color: var(--color-accent) !important; box-shadow: 0 0 0 1px var(--color-accent); }
  .strip-item img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    pointer-events: none;
  }
  .strip-loading, .strip-error {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-subtext2);
    font-size: var(--fs-xs);
  }
  .strip-ts {
    position: absolute;
    bottom: 2px;
    left: 0;
    right: 0;
    text-align: center;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: rgba(255,255,255,0.7);
    text-shadow: 0 1px 3px rgba(0,0,0,0.9);
    letter-spacing: 0.04em;
    pointer-events: none;
  }
  .strip-badge {
    position: absolute;
    top: 2px;
    right: 2px;
    width: 14px;
    height: 14px;
    border-radius: 3px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
  }
  .strip-badge--main    { background: var(--color-accent); color: var(--color-on-accent); }
  .strip-badge--enc     { background: var(--color-success); color: white; right: auto; left: 2px; }
  .strip-badge--enc-err { background: var(--color-danger); color: white; right: auto; left: 2px; }

  /* ── Badge titlebar ───────────────────────────────────────────────── */
  .compare-badge {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    padding: 2px 7px;
    border-radius: var(--radius-xs);
    background: color-mix(in srgb, var(--color-accent) 15%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 35%, transparent);
    color: var(--color-accent);
    flex-shrink: 0;
  }

  /* ── Erreur encodé (overlay bas) ─────────────────────────────────── */
  .enc-error {
    color: var(--color-warning);
    font-size: var(--fs-2xs);
  }

  /* ── Contrôles comparaison (supprimé — plus de bouton) ───────────── */

  /* ── Footer image unique ──────────────────────────────────────────── */
  .single-footer {
    flex-shrink: 0;
    padding: 5px 10px;
    background: var(--color-surface);
    border-top: 1px solid var(--color-border);
    display: flex;
    justify-content: flex-end;
  }
  .single-footer-ts {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    letter-spacing: 0.08em;
  }
</style>