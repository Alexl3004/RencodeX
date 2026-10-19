<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import type { AppFile } from "$lib/stores/types";
  import { Image, RefreshCw } from "@lucide/svelte";
  import { Badge, Button, Modal } from "$components/base";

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

  // ── Curseur avant/après : pointer capture (suit la souris même hors de la zone) ──
  function setSliderFromEvent(e: PointerEvent) {
    if (!compareAreaEl) return;
    const r = compareAreaEl.getBoundingClientRect();
    sliderPct = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
  }
  function onSliderDown(e: PointerEvent) {
    isDraggingSlider = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSliderFromEvent(e);
  }
  function onSliderMove(e: PointerEvent) {
    if (isDraggingSlider) setSliderFromEvent(e);
  }
  function onSliderUp() {
    isDraggingSlider = false;
  }
  function onSliderKey(e: KeyboardEvent) {
    const step = e.shiftKey ? 10 : 2;
    if (e.key === "ArrowLeft") sliderPct = Math.max(0, sliderPct - step);
    else if (e.key === "ArrowRight") sliderPct = Math.min(100, sliderPct + step);
    else if (e.key === "Home") sliderPct = 0;
    else if (e.key === "End") sliderPct = 100;
    else return;
    e.preventDefault();
  }

  // ── Dérivées ─────────────────────────────────────────────────────────────
  let initFilename = $derived(file.path.split(/[\\/]/).pop() ?? file.filename);
  let active       = $derived(thumbs[activeIdx] ?? null);
  let isAnyLoading = $derived(thumbs.some(t => t.src.loading || t.enc?.loading));

</script>

<Modal
  title="Aperçu"
  subtitle={initFilename}
  icon={Image}
  {position}
  width={720}
  height={520}
  resizable={{ minWidth: 520, minHeight: 380 }}
  flush
  {onclose}
>
  {#snippet headerActions()}
    {#if hasOutput}
      <Badge tone="on" class="shrink-0">SOURCE vs ENCODÉ</Badge>
    {/if}
    <Button variant="ghost" size="sm" title="Régénérer les aperçus" aria-label="Régénérer les aperçus" onclick={loadAllThumbs}>
      <RefreshCw class="w-3 h-3 {isAnyLoading ? 'spin' : ''}" />
    </Button>
  {/snippet}

  <div class="win-body">

      <!-- ── Zone image ─────────────────────────────────────────────── -->
      <div class="image-area">

        {#if !active || active.src.loading || (hasOutput && active.enc?.loading)}
          <!-- Chargement -->
          <div class="placeholder">
            <Image class="w-8 h-8 text-subtext2 opacity-20" />
            <span class="placeholder-hint">Génération des aperçus…</span>
          </div>

        {:else if active.src.error}
          <!-- Erreur source -->
          <div class="placeholder placeholder--error">
            <Image class="w-8 h-8 text-subtext2 opacity-15" />
            <span class="placeholder-hint">Aperçu indisponible</span>
            <Button size="sm" onclick={loadAllThumbs}>Réessayer</Button>
          </div>

        {:else if hasOutput && active.src.b64 && active.enc?.b64}
          <!-- ── Slider SOURCE vs ENCODÉ (même frame, même timestamp) ── -->
          <div
            bind:this={compareAreaEl}
            class="compare-area"
            onpointerdown={onSliderDown}
            onpointermove={onSliderMove}
            onpointerup={onSliderUp}
            onpointercancel={onSliderUp}
            onkeydown={onSliderKey}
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
                    <RefreshCw class="w-3 h-3 spin text-subtext2" />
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
</Modal>

<style>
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
    background: var(--color-viewer);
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