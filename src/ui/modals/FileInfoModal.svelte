<script lang="ts">
  import type { AppFile } from "$lib/stores/types";
  import { formatDuration, LANG_NAMES } from "$lib/stores/naming";
  import { formatSize } from "$lib/utils";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { draggable } from "$lib/actions/draggable";
  import {
    X,
    Info,
    Film,
    Music,
    Captions,
    HardDrive,
    Clock,
    Gauge,
    Copy,
    Check,
    FolderOpen,
    Tag,
    Sparkles,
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

  // ── Helpers ──────────────────────────────────────────────────────────────
  function langLabel(code: string): string {
    if (!code || code === "und") return "Indéterminée";
    return LANG_NAMES[code] ?? code.toUpperCase();
  }

  function streamIcon(type: string) {
    if (type === "video") return Film;
    if (type === "audio") return Music;
    if (type === "subtitle") return Captions;
    return HardDrive;
  }

  let dirPath = $derived.by(() => {
    const sep = file.path.includes("\\") ? "\\" : "/";
    const parts = file.path.split(/[\\/]/);
    parts.pop();
    return parts.join(sep) || sep;
  });

  let finalName = $derived.by(() => {
    if (!file.cleaned) return "";
    try {
      return encoder.getDisplayName(file);
    } catch {
      return "";
    }
  });

  // Découpage du renommage — mêmes champs que l'onglet Nommage > Aperçu.
  let cleanedFields = $derived(
    file.cleaned
      ? [
          { key: "Titre", val: file.cleaned.title },
          { key: "Année", val: file.cleaned.year },
          { key: "Saison/Épisode", val: file.cleaned.season_episode },
          { key: "Édition", val: file.cleaned.edition },
          { key: "Résolution", val: file.cleaned.resolution },
          { key: "Source", val: file.cleaned.source },
          { key: "HDR", val: file.cleaned.hdr },
          { key: "Provider", val: file.cleaned.provider },
        ].filter((f) => f.val)
      : [],
  );

  let copiedPath = $state(false);
  async function copyPath() {
    try {
      await navigator.clipboard.writeText(file.path);
      copiedPath = true;
      setTimeout(() => (copiedPath = false), 1200);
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
  aria-label="Informations {file.filename}"
  use:draggable={{
    handle: ".titlebar",
    ignoreFrom: "button",
    resizable: { minWidth: 340, minHeight: 320 },
  }}
>
  <!-- Barre de titre -->
  <div class="titlebar">
    <div class="titlebar-left">
      <div class="win-icon"><Info class="w-3.5 h-3.5" style="color:var(--color-accent);" /></div>
      <span class="win-title" title={file.filename}>{file.filename}</span>
    </div>
    <button class="win-btn win-btn--close" onclick={onclose} aria-label="Fermer">
      <X class="w-3.5 h-3.5" />
    </button>
  </div>

  <!-- Corps -->
  <div class="win-body">
    <!-- Emplacement -->
    <section class="info-section">
      <span class="info-section-title"><FolderOpen class="w-3 h-3 opacity-60" /> Emplacement</span>
      <div class="info-path-row">
        <span class="info-path" title={file.path}>{dirPath}</span>
        <button type="button" class="icon-btn" onclick={copyPath} title="Copier le chemin complet" aria-label="Copier le chemin complet">
          {#if copiedPath}<Check class="w-3 h-3" style="color: var(--color-success);" />{:else}<Copy class="w-3 h-3" />{/if}
        </button>
      </div>
    </section>

    <!-- Statistiques -->
    <section class="info-section">
      <span class="info-section-title"><Gauge class="w-3 h-3 opacity-60" /> Caractéristiques</span>
      <div class="info-grid">
        <div class="info-stat">
          <HardDrive class="w-3 h-3 opacity-60" />
          <span>{formatSize(file.size_mb)}</span>
        </div>
        <div class="info-stat">
          <Clock class="w-3 h-3 opacity-60" />
          <span>{formatDuration(file.duration_secs)}</span>
        </div>
        <div class="info-stat">
          <Gauge class="w-3 h-3 opacity-60" />
          <span>{file.fps ? `${file.fps.toFixed(2)} fps` : "—"}</span>
        </div>
      </div>
      {#if file.hdr_format || file.color_space}
        <div class="info-lines">
          {#if file.hdr_format}
            <div class="info-line"><span class="info-label">HDR</span><span>{file.hdr_format}</span></div>
          {/if}
          {#if file.color_space}
            <div class="info-line"><span class="info-label">Espace couleur</span><span>{file.color_space}</span></div>
          {/if}
        </div>
      {/if}
    </section>

    <!-- Nommage -->
    <section class="info-section">
      <span class="info-section-title"><Tag class="w-3 h-3 opacity-60" /> Nommage</span>
      <div class="info-name-block">
        <span class="info-label">Nom original</span>
        <span class="info-name-value" title={file.filename}>{file.filename}</span>
      </div>
      {#if finalName}
        <div class="info-name-block">
          <span class="info-label">Nom renommé</span>
          <span class="info-name-value info-name-value--new" title="{finalName}{file.output_ext}">{finalName}{file.output_ext}</span>
        </div>
      {/if}
      {#if cleanedFields.length}
        <div class="info-breakdown">
          <span class="info-label info-breakdown-title"><Sparkles class="w-2.5 h-2.5" /> Découpage</span>
          {#each cleanedFields as f}
            <div class="info-line">
              <span class="info-label">{f.key}</span>
              <span class="info-breakdown-val" title={f.val}>{f.val}</span>
            </div>
          {/each}
        </div>
      {/if}
    </section>

    <!-- Pistes -->
    <section class="info-section">
      <span class="info-section-title"><Film class="w-3 h-3 opacity-60" /> Pistes</span>
      <div class="info-streams">
        {#each file.streams as s (s.index)}
          {@const Icon = streamIcon(s.codec_type)}
          <div class="info-stream-row">
            <Icon class="w-3 h-3 shrink-0 opacity-60" />
            <span class="info-stream-idx">#{s.index}</span>
            <span class="info-stream-codec">{s.codec_name?.toUpperCase() ?? "?"}</span>
            {#if s.width && s.height}
              <span class="info-stream-res">{s.width}×{s.height}</span>
            {/if}
            {#if s.codec_type === "audio" || s.codec_type === "subtitle"}
              <span class="info-stream-lang" title={s.language}>{langLabel(s.language)}</span>
            {/if}
            {#if s.title}
              <span class="info-stream-title truncate" title={s.title}>{s.title}</span>
            {/if}
          </div>
        {/each}
      </div>

      {#if file.external_subs?.length}
        <div class="info-streams info-streams--ext">
          {#each file.external_subs as ext}
            <div class="info-stream-row">
              <Captions class="w-3 h-3 shrink-0 opacity-60" />
              <span class="info-stream-codec">{ext.codec === "ass" ? "ASS" : "SRT"}</span>
              <span class="info-stream-lang">{langLabel(ext.language)}</span>
              <span class="info-stream-title truncate" title={ext.path}>
                {ext.path.split(/[\\/]/).pop()}
              </span>
            </div>
          {/each}
        </div>
      {/if}
    </section>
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
    width: 380px;
    max-width: 92vw;
    height: 520px;
    max-height: 82vh;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6), 0 0 0 0.5px rgba(255, 255, 255, 0.04);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: info-in 0.12s cubic-bezier(0.2, 0, 0, 1.3) both;
  }
  @keyframes info-in {
    from { opacity: 0; transform: scale(0.96) translateY(-4px); }
    to   { opacity: 1; transform: scale(1) translateY(0); }
  }

  /* ── Barre de titre ───────────────────────────────────────────────── */
  .titlebar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    height: 40px;
    padding: 0 6px 0 12px;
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
    width: 24px;
    height: 24px;
    border-radius: var(--radius-xs);
    background: color-mix(in srgb, var(--color-accent) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 28%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .win-title {
    font-family: "Geist Mono", monospace;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .win-btn {
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition: background 0.1s, color 0.1s;
    border-radius: var(--radius-xs);
    flex-shrink: 0;
  }
  .win-btn:hover { background: var(--color-panel2); color: var(--color-text); }
  .win-btn--close:hover { background: #c42b1c; color: #fff; }

  /* ── Corps ────────────────────────────────────────────────────────── */
  .win-body {
    flex: 1;
    min-height: 0;
    padding: 12px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
    scrollbar-width: thin;
    scrollbar-color: var(--color-border) transparent;
  }

  .info-section {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding-bottom: 12px;
    border-bottom: 1px solid color-mix(in srgb, var(--color-border) 70%, transparent);
  }
  .info-section:last-child {
    padding-bottom: 0;
    border-bottom: none;
  }
  .info-section-title {
    display: flex;
    align-items: center;
    gap: 5px;
    font-family: "Geist Mono", monospace;
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--color-subtext);
  }

  /* Chemin */
  .info-path-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
  }
  .info-path {
    flex: 1;
    min-width: 0;
    font-family: "Geist Mono", monospace;
    font-size: 10px;
    color: var(--color-subtext);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    direction: rtl;
    text-align: left;
  }
  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    flex-shrink: 0;
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    border-radius: var(--radius-xs);
    transition: background 0.1s, color 0.1s, border-color 0.1s;
  }
  .icon-btn:hover { border-color: var(--color-accent); color: var(--color-accent); }

  /* Stats */
  .info-grid {
    display: flex;
    gap: 14px;
    flex-wrap: wrap;
  }
  .info-stat {
    display: flex;
    align-items: center;
    gap: 5px;
    font-family: "Geist Mono", monospace;
    font-size: 11px;
    color: var(--color-text);
  }
  .info-lines {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .info-line {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-family: "Geist Mono", monospace;
    font-size: 10px;
    color: var(--color-subtext);
  }
  .info-label { color: var(--color-subtext2, var(--color-subtext)); flex-shrink: 0; }

  /* Nommage */
  .info-name-block {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .info-name-value {
    font-family: "Geist Mono", monospace;
    font-size: 11px;
    color: var(--color-text);
    word-break: break-all;
    padding: 5px 8px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
  }
  .info-name-value--new {
    color: var(--color-accent);
    border-color: color-mix(in srgb, var(--color-accent) 35%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 6%, var(--color-surface));
  }

  .info-breakdown {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 2px;
    padding: 8px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-surface) 60%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-border) 70%, transparent);
  }
  .info-breakdown-title {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--color-accent);
    margin-bottom: 2px;
  }
  .info-breakdown-val {
    color: var(--color-text);
    text-align: right;
    max-width: 60%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Pistes */
  .info-streams { display: flex; flex-direction: column; gap: 4px; }
  .info-streams--ext {
    margin-top: 6px;
    padding-top: 6px;
    border-top: 1px dashed color-mix(in srgb, var(--color-border) 80%, transparent);
  }
  .info-stream-row {
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: "Geist Mono", monospace;
    font-size: 10px;
    color: var(--color-text);
    padding: 3px 6px;
    border-radius: var(--radius-xs);
  }
  .info-stream-row:hover { background: var(--color-panel2); }
  .info-stream-idx { color: var(--color-subtext); flex-shrink: 0; }
  .info-stream-codec {
    font-weight: 700;
    flex-shrink: 0;
    color: var(--color-accent);
  }
  .info-stream-res, .info-stream-lang {
    flex-shrink: 0;
    color: var(--color-subtext);
  }
  .info-stream-title {
    min-width: 0;
    color: var(--color-subtext);
    opacity: 0.8;
  }
</style>