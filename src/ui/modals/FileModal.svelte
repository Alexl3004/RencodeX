<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { filesStore } from "$lib/stores/files.store.svelte";
  import { formatDuration, LANG_NAMES } from "$lib/stores/naming";
  import type { AppFile, ExternalSubtitleTrack } from "$lib/stores/types";

  import { formatSize } from "$lib/utils";
  import { invoke } from "@tauri-apps/api/core";
  import {
    X,
    Film,
    Volume2,
    Subtitles,
    Clock,
    HardDrive,
    Gauge,
    Activity,
    Plus,
    Trash2,
    Image,
  } from "@lucide/svelte";
  import { draggable } from "$lib/actions/draggable";

  type Props = {
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
  };

  let { file, position, onclose }: Props = $props();

  let initFilename = $derived(file.path.split(/[\\/]/).pop() ?? file.filename);

  // Langues effectives (streams + overrides "und"), pour rester cohérent avec
  // le tableau principal : jamais de doublon, et à jour dès qu'une piste est
  // réassignée.
  function effectiveLangs(codecType: "audio" | "subtitle"): string[] {
    const overrides =
      codecType === "audio"
        ? (encoder.audioOverrides[file.path] ?? {})
        : (encoder.subOverrides[file.path] ?? {});
    const set = new Set<string>();
    for (const s of file.streams) {
      if (s.codec_type !== codecType) continue;
      set.add(overrides[s.index] || s.language);
    }
    // Inclure les langues des sous-titres externes ajoutés via la modal
    if (codecType === "subtitle" && file.external_subs) {
      for (const ext of file.external_subs) {
        if (ext.language) set.add(ext.language);
      }
    }
    return [...set];
  }
  function streamLang(s: { codec_type: string; index: number; language: string }): string {
    const overrides =
      s.codec_type === "audio"
        ? encoder.audioOverrides[file.path]
        : s.codec_type === "subtitle"
          ? encoder.subOverrides[file.path]
          : undefined;
    return overrides?.[s.index] || s.language;
  }
  let audio_langs = $derived(effectiveLangs("audio"));
  let sub_langs = $derived(effectiveLangs("subtitle"));

  const STATUS_MAP: Record<string, { label: string; color: string }> = {
    analysing: { label: "Analyse…", color: "var(--color-accent)" },
    encoding: { label: "En cours", color: "var(--color-accent)" },
    queued: { label: "En file", color: "var(--color-subtext)" },
    ready: { label: "Prêt", color: "var(--color-success)" },
    done: { label: "Terminé", color: "var(--color-success)" },
    error: { label: "Erreur", color: "var(--color-danger)" },
  };

  const STREAM_ICON: Record<string, any> = {
    video: Film,
    audio: Volume2,
    subtitle: Subtitles,
  };

  const LANG_OPTIONS = [
    { value: "fre", label: "FRE" },
    { value: "eng", label: "ENG" },
    { value: "ger", label: "GER" },
    { value: "spa", label: "SPA" },
    { value: "ita", label: "ITA" },
    { value: "por", label: "POR" },
    { value: "jpn", label: "JPN" },
    { value: "zho", label: "ZHO" },
    { value: "kor", label: "KOR" },
    { value: "ara", label: "ARA" },
    { value: "rus", label: "RUS" },
    { value: "und", label: "UND" },
  ];

  // ── Thumbnail ──
  let thumbB64 = $state<string | null>(null);
  let thumbLoading = $state(false);
  let thumbError = $state(false);

  /** Calcule le timestamp de seek : 20 % de la durée, plafonné à 30 s */
  function thumbTimestamp(durSecs: number): string {
    const t = Math.max(1, Math.min(30, Math.floor(durSecs * 0.20)));
    const h = Math.floor(t / 3600).toString().padStart(2, "0");
    const m = Math.floor((t % 3600) / 60).toString().padStart(2, "0");
    const s = (t % 60).toString().padStart(2, "0");
    return `${h}:${m}:${s}`;
  }

  $effect(() => {
    // Déclenché à chaque ouverture (file change)
    thumbB64 = null;
    thumbError = false;
    thumbLoading = true;

    const ts = thumbTimestamp(file.duration_secs ?? 60);
    invoke<string>("generate_thumbnail", { path: file.path, timestamp: ts })
      .then((b64) => { thumbB64 = b64; })
      .catch(() => { thumbError = true; })
      .finally(() => { thumbLoading = false; });
  });

  let modalSE = $derived(extractSE(file.path));
  let result = $derived(file.result);
  let gainPct = $derived(
    result && result.original_mb > 0
      ? ((result.original_mb - result.encoded_mb) / result.original_mb) * 100
      : null,
  );

  // ── Positionnement automatique ──
  let popoverEl = $state<HTMLDivElement | null>(null);

  let popoverStyle = $derived.by(() => {
    if (!popoverEl) return { left: position.x, top: position.y + 8 };
    const rect = popoverEl.getBoundingClientRect();
    const viewWidth = window.innerWidth;
    const viewHeight = window.innerHeight;

    let left = position.x;
    let top = position.y + 8;

    if (left + rect.width > viewWidth - 12) {
      left = viewWidth - rect.width - 12;
    }
    if (left < 12) left = 12;

    if (top + rect.height > viewHeight - 12) {
      top = position.y - rect.height - 8;
      if (top < 12) top = 12;
    }

    return { left, top };
  });

  // ── Sous-titres externes ──
  async function pickAndAddSub() {
    const dialog = await import("@tauri-apps/plugin-dialog");
    const selected = await dialog.open({
      filters: [{ name: "Sous-titres", extensions: ["srt", "ass"] }],
      multiple: false,
    });
    if (selected && typeof selected === "string") {
      const codec = selected.toLowerCase().endsWith(".ass") ? "ass" : "subrip";
      const defaultLang = "fre";
      const track: ExternalSubtitleTrack = {
        path: selected,
        language: defaultLang,
        title: LANG_NAMES[defaultLang] ?? "",
        codec,
      };
      filesStore.addExternalSub(file.path, track);
    }
  }

  function removeExternalSub(trackPath: string) {
    filesStore.removeExternalSub(file.path, trackPath);
  }

  function updateExternalSubLang(trackPath: string, lang: string) {
    filesStore.updateExternalSubLang(file.path, trackPath, lang);
  }

  function updateExternalSubTitle(trackPath: string, title: string) {
    if (typeof filesStore.updateExternalSubTitle === "function") {
      filesStore.updateExternalSubTitle(file.path, trackPath, title);
    }
  }

  /** Extrait le numéro de saison/épisode depuis un chemin de fichier.
   * Supporte : S01E02, S01E02-E03, 1x02, "- 02", "E01" (sous-titres). */
  function extractSE(path: string): string {
    const filename = path.split(/[\\/]/).pop() ?? path;
    // Format standard : S01E02 ou S01E02-E03
    const mStd = filename.match(/S(\d{1,2})E(\d{2,})(?:-E(\d{2,}))?/i);
    if (mStd) {
      const s = mStd[1].padStart(2, "0");
      const e1 = mStd[2];
      return mStd[3] ? `S${s}E${e1}-E${mStd[3]}` : `S${s}E${e1}`;
    }
    // Format "- 02" : tiret suivi d'un numéro d'épisode (animes SubsPlease, etc.)
    const mDash = filename.match(/[\s-]+(\d{2,3})[\s([]/);
    if (mDash) return `E${mDash[1]}`;
    // Format "E01" standalone (fichiers de sous-titres)
    const mE = filename.match(/\bE(\d+)\b/i);
    if (mE) return `E${mE[1].padStart(2, "0")}`;
    return "";
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape") onclose();
  }}
/>

<!-- Overlay transparent pour fermer au clic en dehors -->
<div
  class="backdrop"
  role="presentation"
  onclick={onclose}
  oncontextmenu={(e) => {
    e.preventDefault();
    onclose();
  }}
></div>

<!-- Popover -->
<div
  bind:this={popoverEl}
  class="popover"
  style="left:{popoverStyle.left}px; top:{popoverStyle.top}px;"
  role="dialog"
  aria-modal="true"
  aria-label="Détails du fichier"
  use:draggable={{
    handle: ".popover-header",
    ignoreFrom: "button",
    resizable: { minWidth: 380, minHeight: 320 },
  }}
>
  <!-- ── Header ── -->
  <div class="popover-header">
    <div class="header-left">
      <div class="file-icon">
        <Film class="w-4 h-4" style="color: var(--color-accent);" />
      </div>
      <div class="header-title">
        <div style="display: flex; align-items: center; gap: 6px; min-width: 0;">
          <span class="header-name" title={initFilename}>{initFilename}</span>
          {#if modalSE}
            <span class="se-badge" style="flex-shrink: 0;">{modalSE}</span>
          {/if}
        </div>
        {#if STATUS_MAP[file.status]}
          <span
            class="status-pill"
            style="color: {STATUS_MAP[file.status].color};"
          >
            {STATUS_MAP[file.status].label}
          </span>
        {/if}
      </div>
    </div>
    <button onclick={onclose} class="close-btn" aria-label="Fermer">
      <X class="w-4 h-4" />
    </button>
  </div>

  <!-- ── Body ── -->
  <div class="popover-body">
    <!-- ── Thumbnail ── -->
    <div class="thumb-wrap">
      {#if thumbLoading}
        <div class="thumb-placeholder thumb-placeholder--loading">
          <Image class="w-5 h-5" style="color: var(--color-subtext2); opacity:0.4;" />
          <span class="thumb-hint">Génération de l'aperçu…</span>
        </div>
      {:else if thumbB64}
        <img
          class="thumb-img"
          src="data:image/jpeg;base64,{thumbB64}"
          alt="Aperçu {initFilename}"
          draggable="false"
        />
      {:else if thumbError}
        <div class="thumb-placeholder thumb-placeholder--error">
          <Image class="w-5 h-5" style="color: var(--color-subtext2); opacity:0.3;" />
          <span class="thumb-hint">Aperçu indisponible</span>
        </div>
      {/if}
    </div>

    <!-- Métriques -->
    <div class="metrics-row">
      <div class="metric">
        <HardDrive class="metric-icon" />
        <span class="metric-val">{formatSize(file.size_mb)}</span>
        <span class="metric-label">Taille</span>
      </div>
      <div class="metric-div"></div>
      <div class="metric">
        <Clock class="metric-icon" />
        <span class="metric-val">{formatDuration(file.duration_secs)}</span>
        <span class="metric-label">Durée</span>
      </div>
      <div class="metric-div"></div>
      <div class="metric">
        <Gauge class="metric-icon" />
        <span class="metric-val">{file.fps?.toFixed(2) ?? "—"}</span>
        <span class="metric-label">FPS</span>
      </div>
      {#if gainPct !== null}
        <div class="metric-div"></div>
        <div class="metric">
          <Activity class="metric-icon" />
          <span class="metric-val" style="color: var(--color-success);"
            >−{gainPct.toFixed(1)}%</span
          >
          <span class="metric-label">Gain</span>
        </div>
      {/if}
    </div>

    <!-- Fichier source (chemin complet) -->
    <div class="source-info">
      <span class="source-label">Fichier source</span>
      <div class="source-path" title={file.path}>{file.path}</div>
    </div>

    <!-- Langs -->
    {#if audio_langs?.length > 0 || sub_langs?.length > 0}
      <div class="langs-row">
        {#if audio_langs?.length > 0}
          <div class="lang-group">
            <div class="lang-group-hdr">
              <span class="section-title">Audio</span>
              {#if encoder.fileSelAudio.has(file.path)}
                <span class="override-badge">override</span>
              {/if}
            </div>
            <div class="lang-chips">
              {#each audio_langs as lang}
                {@const active = (
                  encoder.fileSelAudio.get(file.path) ?? encoder.selAudio
                ).has(lang)}
                <span class="lang-chip {active ? 'lang-chip--audio' : ''}"
                  >{lang.toUpperCase()}</span
                >
              {/each}
            </div>
          </div>
        {/if}
        <div class="lang-group">
          <div class="lang-group-hdr">
            <span class="section-title">Sous-titres</span>
            {#if encoder.fileSelSubs.has(file.path)}
              <span class="override-badge">override</span>
            {/if}
          </div>
          <div class="lang-chips">
            {#if sub_langs?.length > 0}
              {#each sub_langs as lang}
                {@const active = (
                  encoder.fileSelSubs.get(file.path) ?? encoder.selSubs
                ).has(lang)}
                <span class="lang-chip {active ? 'lang-chip--sub' : ''}"
                  >{lang.toUpperCase()}</span
                >
              {/each}
            {:else}
              <span class="empty-label">Aucun</span>
            {/if}
          </div>
        </div>
      </div>
    {/if}

    <!-- Flux -->
    {#if file.streams?.length > 0}
      <div class="section">
        <span class="section-title">Flux ({file.streams.length})</span>
        <div class="stream-table">
          {#each file.streams as s}
            {@const Icon = STREAM_ICON[s.codec_type] ?? Film}
            <div class="stream-row">
              <span class="stream-type">
                <Icon class="w-3 h-3" />
                {s.codec_type?.toUpperCase()}
              </span>
              <span class="stream-codec">{s.codec_name}</span>
              {#if s.width && s.height}
                <span class="stream-dim">{s.width}×{s.height}</span>
              {/if}
              <span class="stream-lang"
                >{streamLang(s)?.toUpperCase() || "UND"}</span
              >
            </div>
          {/each}
        </div>
      </div>
    {/if}

    <!-- ── Sous-titres externes ── -->
    <div class="section">
      <div class="ext-sub-header">
        <span class="section-title">Sous-titres externes</span>
        <button class="add-sub-btn" onclick={pickAndAddSub} title="Ajouter un fichier .srt/.ass">
          <Plus class="w-3 h-3" />
          <span>Ajouter</span>
        </button>
      </div>

      {#if file.external_subs?.length > 0}
        <div class="ext-sub-list">
          {#each file.external_subs as ext}
            {@const extSE = extractSE(ext.path)}
            {@const fileSE = file.cleaned?.season_episode ?? ""}
            {@const seMismatch = !!extSE && !!fileSE && extSE.toUpperCase() !== fileSE.toUpperCase()}
            <div class="ext-sub-row">
              <span class="ext-sub-codec">{ext.codec === "ass" ? "ASS" : "SRT"}</span>
              <span class="ext-sub-name" title={ext.path}>
                {ext.path.split(/[\\/]/).pop()}
                {#if extSE}
                  <span class="se-badge" class:se-badge--mismatch={seMismatch} title={seMismatch ? `Épisode vidéo : ${fileSE}` : ""}>
                    {extSE}
                  </span>
                {/if}
              </span>
              <input
                type="text"
                class="ext-sub-title-input"
                placeholder="Titre…"
                value={ext.title ?? ""}
                oninput={(e) => updateExternalSubTitle(ext.path, (e.target as HTMLInputElement).value)}
              />
              <select
                class="ext-sub-lang-select"
                value={ext.language}
                onchange={(e) => {
                  const lang = (e.target as HTMLSelectElement).value;
                  updateExternalSubLang(ext.path, lang);
                  if (!ext.title || LANG_NAMES[ext.language] === ext.title) {
                    updateExternalSubTitle(ext.path, LANG_NAMES[lang] ?? "");
                  }
                }}
              >
                {#each LANG_OPTIONS as opt}
                  <option value={opt.value}>{opt.label}</option>
                {/each}
              </select>
              <button
                class="ext-sub-remove"
                onclick={() => removeExternalSub(ext.path)}
                title="Supprimer cette piste"
                aria-label="Supprimer {ext.path.split(/[\\/]/).pop()}"
              >
                <Trash2 class="w-3 h-3" />
              </button>
            </div>
          {/each}
        </div>
      {:else}
        <div class="ext-sub-empty">
          <span class="empty-label">Aucun fichier externe associé</span>
        </div>
      {/if}
    </div>

    <!-- Résultat encodage -->
    {#if result}
      <div class="section">
        <span class="section-title">Résultat encodage</span>
        <div class="result-grid">
          <div class="result-cell">
            <span class="result-label">Original</span>
            <span class="result-val">{formatSize(result.original_mb)}</span>
          </div>
          <div class="result-cell">
            <span class="result-label">Encodé</span>
            <span class="result-val">{formatSize(result.encoded_mb)}</span>
          </div>
          <div class="result-cell">
            <span class="result-label">Durée</span>
            <span class="result-val"
              >{formatDuration(result.duration_secs)}</span
            >
          </div>
        </div>
      </div>
    {/if}
  </div>
</div>

<style>
  /* ── Thumbnail ── */
  .thumb-wrap {
    width: 100%;
    border-radius: var(--radius-sm);
    overflow: hidden;
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    flex-shrink: 0;
    min-height: 60px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .thumb-img {
    display: block;
    width: 100%;
    height: auto;
    max-height: 200px;
    object-fit: cover;
    border-radius: var(--radius-sm);
  }
  .thumb-placeholder {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 20px;
    width: 100%;
  }
  .thumb-hint {
    font-family: "Geist Mono", monospace;
    font-size: 9px;
    color: var(--color-subtext2);
    text-transform: uppercase;
    letter-spacing: 0.1em;
    opacity: 0.6;
  }
  .thumb-placeholder--loading .thumb-hint {
    animation: thumb-pulse 1.4s ease-in-out infinite;
  }
  @keyframes thumb-pulse {
    0%, 100% { opacity: 0.4; }
    50%       { opacity: 0.9; }
  }

  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 9998;
    background: transparent;
    /* capture les clics sans fond visible */
  }

  .popover {
    position: fixed;
    z-index: 9999;
    width: 480px;
    max-width: 92vw;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    max-height: 80vh;
  }

  /* Header */
  .popover-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
    background: var(--color-surface);
  }
  .header-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .file-icon {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 25%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .header-title {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }
  .header-name {
    font-family: "Geist Mono", monospace;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 300px;
  }
  .status-pill {
    font-family: "Geist Mono", monospace;
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.1em;
  }
  .se-badge {
    display: inline-block;
    margin-left: 4px;
    font-family: "Geist Mono", monospace;
    font-size: 9px;
    padding: 1px 4px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-subtext) 10%, transparent);
    color: var(--color-subtext);
    border: 1px solid color-mix(in srgb, var(--color-subtext) 20%, var(--color-border));
    vertical-align: middle;
    flex-shrink: 0;
    letter-spacing: 0.02em;
  }
  .se-badge--mismatch {
    background: color-mix(in srgb, #f59e0b 12%, transparent);
    color: #f59e0b;
    border-color: color-mix(in srgb, #f59e0b 30%, var(--color-border));
  }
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
    flex-shrink: 0;
    transition:
      background 0.1s,
      color 0.1s,
      border-color 0.1s;
  }
  .close-btn:hover {
    background: var(--color-panel2);
    border-color: var(--color-border);
    color: var(--color-text);
  }

  /* Body */
  .popover-body {
    flex: 1;
    overflow-y: auto;
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  /* Metrics */
  .metrics-row {
    display: flex;
    align-items: center;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    flex-shrink: 0;
  }
  .metric {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
  }
  .metric-val {
    font-family: "Geist Mono", monospace;
    font-size: 12px;
    font-weight: 700;
    color: var(--color-text);
    line-height: 1;
  }
  .metric-label {
    font-size: 8px;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--color-subtext);
    font-family: "Geist Mono", monospace;
  }
  .metric-div {
    width: 1px;
    height: 22px;
    background: var(--color-border);
    flex-shrink: 0;
  }

  /* Source info */
  .source-info {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 2px 0;
  }
  .source-label {
    font-family: "Geist Mono", monospace;
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: var(--color-subtext);
  }
  .source-path {
    font-family: "Geist Mono", monospace;
    font-size: 10px;
    color: var(--color-subtext);
    word-break: break-all;
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
  }

  /* Langs */
  .langs-row {
    display: flex;
    gap: 12px;
  }
  .lang-group {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .lang-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  .lang-group-hdr {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .override-badge {
    font-family: "Geist Mono", monospace;
    font-size: 8px;
    font-weight: 700;
    padding: 0px 5px;
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 25%, transparent);
    color: var(--color-accent);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .lang-chip {
    font-family: "Geist Mono", monospace;
    font-size: 9px;
    font-weight: 600;
    padding: 1px 7px;
    border-radius: var(--radius-full);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext2);
    opacity: 0.5;
  }
  .lang-chip--audio {
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 35%, transparent);
    color: var(--color-accent);
    opacity: 1;
  }
  .lang-chip--sub {
    background: color-mix(in srgb, var(--color-success) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-success) 30%, transparent);
    color: var(--color-success);
    opacity: 1;
  }

  /* Section */
  .section {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .section-title {
    font-family: "Geist Mono", monospace;
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: var(--color-subtext);
  }
  .empty-label {
    font-size: 10px;
    font-style: italic;
    color: var(--color-subtext);
  }

  /* Streams */
  .stream-table {
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    overflow-y: auto;
    max-height: 160px;
  }
  .stream-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    font-family: "Geist Mono", monospace;
    font-size: 10px;
    border-bottom: 1px solid
      color-mix(in srgb, var(--color-border) 40%, transparent);
  }
  .stream-row:last-child {
    border-bottom: none;
  }
  .stream-row:nth-child(even) {
    background: color-mix(in srgb, var(--color-surface) 60%, transparent);
  }
  .stream-type {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--color-accent);
    font-weight: 600;
    min-width: 66px;
  }
  .stream-codec {
    color: var(--color-text);
    flex: 1;
  }
  .stream-dim {
    color: var(--color-subtext);
  }
  .stream-lang {
    font-size: 9px;
    padding: 0px 5px;
    border-radius: var(--radius-full);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext2);
  }

  /* External subtitles */
  .ext-sub-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .add-sub-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: var(--radius-xs);
    border: 1px solid color-mix(in srgb, var(--color-success) 30%, transparent);
    background: color-mix(in srgb, var(--color-success) 8%, transparent);
    color: var(--color-success);
    font-family: "Geist Mono", monospace;
    font-size: 9px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background 0.1s,
      border-color 0.1s;
  }
  .add-sub-btn:hover {
    background: color-mix(in srgb, var(--color-success) 16%, transparent);
    border-color: color-mix(in srgb, var(--color-success) 50%, transparent);
  }
  .ext-sub-list {
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    overflow: hidden;
  }
  .ext-sub-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 8px;
    font-family: "Geist Mono", monospace;
    font-size: 10px;
    border-bottom: 1px solid
      color-mix(in srgb, var(--color-border) 40%, transparent);
  }
  .ext-sub-row:last-child {
    border-bottom: none;
  }
  .ext-sub-row:nth-child(even) {
    background: color-mix(in srgb, var(--color-surface) 60%, transparent);
  }
  .ext-sub-codec {
    font-size: 8px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--color-success) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-success) 30%, transparent);
    color: var(--color-success);
    flex-shrink: 0;
  }
  .ext-sub-name {
    flex: 1;
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .ext-sub-title-input {
    font-family: "Geist Mono", monospace;
    font-size: 9px;
    padding: 1px 5px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
    outline: none;
    flex: 1;
    min-width: 0;
    transition: border-color 0.1s;
  }
  .ext-sub-title-input::placeholder {
    color: var(--color-subtext2);
    opacity: 0.5;
  }
  .ext-sub-title-input:hover,
  .ext-sub-title-input:focus {
    border-color: var(--color-accent);
  }

  .ext-sub-lang-select {
    font-family: "Geist Mono", monospace;
    font-size: 9px;
    font-weight: 600;
    padding: 1px 4px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext2);
    cursor: pointer;
    flex-shrink: 0;
    appearance: none;
    -webkit-appearance: none;
    text-align: center;
    outline: none;
    transition: border-color 0.1s;
  }
  .ext-sub-lang-select:hover,
  .ext-sub-lang-select:focus {
    border-color: var(--color-accent);
    color: var(--color-text);
  }
  .ext-sub-remove {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    border-radius: var(--radius-xs);
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    flex-shrink: 0;
    transition:
      background 0.1s,
      color 0.1s,
      border-color 0.1s;
  }
  .ext-sub-remove:hover {
    background: color-mix(in srgb, var(--color-danger) 12%, transparent);
    border-color: color-mix(in srgb, var(--color-danger) 30%, transparent);
    color: var(--color-danger);
  }
  .ext-sub-empty {
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    border: 1px dashed var(--color-border);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  /* Result */
  .result-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
  }
  .result-cell {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
  }
  .result-label {
    font-size: 8px;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--color-subtext);
    font-family: "Geist Mono", monospace;
  }
  .result-val {
    font-family: "Geist Mono", monospace;
    font-size: 12px;
    font-weight: 700;
    color: var(--color-text);
  }
</style>