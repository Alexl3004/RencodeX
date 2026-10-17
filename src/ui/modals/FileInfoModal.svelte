<script lang="ts">
  import type { AppFile, StreamExtra } from "$lib/stores/types";
  import { formatDuration, LANG_NAMES } from "$lib/stores/naming";
  import { formatSize } from "$lib/utils";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { draggable } from "$lib/actions/draggable";
  import { computeCopyHint, computeCopyAlert, NO_COPY_HINT } from "$lib/stores/files/copyHint";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";
  import { effectiveChapters, hasChapterEdits } from "$lib/stores/encoding/chapterEdits";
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
    Layers,
    ShieldCheck,
    TriangleAlert,
    Bookmark,
    FileText,
    Pencil,
  } from "@lucide/svelte";

  type Props = {
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
    /** Ouvre l'éditeur de chapitres (la fiche se ferme : une seule fenêtre à la fois). */
    onchapters?: (file: AppFile, x: number, y: number) => void;
  };

  let { file, position, onclose, onchapters }: Props = $props();

  // Mode vidéo effectif de ce fichier (préréglage propre, sinon réglages globaux).
  let fileVideoMode = $derived(encoder.settingsFor(file.preset_id).videoMode);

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

  // ── Détails techniques (ffprobe) ─────────────────────────────────────────
  const VIDEO_CODEC_NAMES: Record<string, string> = {
    av1: "AV1",
    hevc: "HEVC (H.265)",
    h265: "HEVC (H.265)",
    h264: "AVC (H.264)",
    vp9: "VP9",
    vp8: "VP8",
    mpeg2video: "MPEG-2",
    mpeg4: "MPEG-4",
    vc1: "VC-1",
    wmv3: "WMV",
  };

  function videoCodecLabel(name: string | undefined): string {
    if (!name) return "?";
    return VIDEO_CODEC_NAMES[name.toLowerCase()] ?? name.toUpperCase();
  }

  function extraOf(index: number): StreamExtra | undefined {
    return file.stream_extras?.find((e) => e.index === index);
  }

  /** « 3,52 Mb/s » / « 640 kb/s » */
  function formatBitrate(bps: number | null | undefined): string {
    if (!bps || bps <= 0) return "";
    if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(2).replace(".", ",")} Mb/s`;
    return `${Math.round(bps / 1000)} kb/s`;
  }

  /** Niveau ffprobe → notation habituelle (4.0, 5.1…), selon le codec. */
  function formatLevel(codec: string, level: number | null | undefined): string {
    if (level == null || level <= 0) return "";
    const c = codec.toLowerCase();
    if (c === "av1") {
      // seq_level_idx : 0→2.0, 1→2.1, … 4→3.0, 8→4.0, 12→5.0…
      return `${2 + (level >> 2)}.${level & 3}`;
    }
    if (c === "hevc" || c === "h265") {
      const v = level / 30;
      return Number.isInteger(v) ? `${v}.0` : v.toFixed(1);
    }
    if (c === "h264") return (level / 10).toFixed(1);
    return String(level);
  }

  function formatChannels(x: StreamExtra | undefined): string {
    if (!x?.channels) return "";
    const layout = x.channel_layout?.replace(/\(.*\)/, "") ?? "";
    const known: Record<string, string> = {
      mono: "Mono",
      stereo: "Stéréo",
      "5.1": "5.1",
      "7.1": "7.1",
      "2.1": "2.1",
    };
    return known[layout] ?? (x.channels === 1 ? "Mono" : x.channels === 2 ? "Stéréo" : `${x.channels} ch`);
  }

  function formatRange(r: string | undefined): string {
    if (r === "tv") return "Limitée (TV)";
    if (r === "pc") return "Complète (PC)";
    return "";
  }

  function formatScan(f: string | undefined): string {
    if (!f || f === "unknown") return "";
    return f === "progressive" ? "Progressif" : "Entrelacé";
  }

  let videoStream = $derived(file.streams.find((s) => s.codec_type === "video"));
  let videoExtra = $derived(videoStream ? extraOf(videoStream.index) : undefined);

  /** Lignes affichées dans la section « Vidéo » (les valeurs vides sont masquées). */
  let videoLines = $derived.by(() => {
    if (!videoStream) return [];
    const x = videoExtra;
    const lvl = formatLevel(videoStream.codec_name, x?.level);
    const profile = [x?.profile, lvl ? `L${lvl}` : ""].filter(Boolean).join(" · ");
    return [
      { key: "Codec", val: videoCodecLabel(videoStream.codec_name) },
      { key: "Profil", val: profile },
      {
        key: "Résolution",
        val: videoStream.width && videoStream.height ? `${videoStream.width}×${videoStream.height}` : "",
      },
      { key: "Ratio", val: x?.display_aspect_ratio && x.display_aspect_ratio !== "0:1" ? x.display_aspect_ratio : "" },
      { key: "Images/s", val: file.fps ? `${file.fps.toFixed(3).replace(/\.?0+$/, "")} fps` : "" },
      { key: "Format de pixel", val: x?.pix_fmt ?? "" },
      { key: "Profondeur", val: x?.bit_depth ? `${x.bit_depth} bits` : "" },
      { key: "Plage couleur", val: formatRange(x?.color_range) },
      { key: "Balayage", val: formatScan(x?.field_order) },
      { key: "Débit vidéo", val: formatBitrate(x?.bit_rate) },
    ].filter((l) => l.val);
  });

  // ── Dolby Vision, tags globaux, chapitres ───────────────────────────────
  const DV_COMPAT: Record<number, string> = {
    1: "HDR10",
    2: "SDR",
    4: "HLG",
    6: "HDR10",
  };

  /** « Profil 8.1 · niveau 6 · RPU » — vide si le fichier n'est pas Dolby Vision. */
  let dvLine = $derived.by(() => {
    const dv = file.dolby_vision;
    if (!dv) return "";
    const profile =
      dv.profile != null
        ? `Profil ${dv.profile}${dv.bl_compat_id != null ? `.${dv.bl_compat_id}` : ""}`
        : "Détecté";
    return [
      profile,
      dv.level != null ? `niveau ${dv.level}` : "",
      dv.rpu_present ? "RPU" : "",
      dv.el_present ? "couche EL" : "",
    ]
      .filter(Boolean)
      .join(" · ");
  });

  /** Couche de base compatible (HDR10 / SDR / HLG), si connue. */
  let dvBase = $derived.by(() => {
    const id = file.dolby_vision?.bl_compat_id;
    if (id == null || id === 0) return id === 0 ? "Aucune (propriétaire)" : "";
    return DV_COMPAT[id] ?? "";
  });

  const TAG_LABELS: Record<string, string> = {
    title: "Titre",
    encoder: "Encodeur",
    creation_time: "Création",
    comment: "Commentaire",
    description: "Description",
    artist: "Artiste",
    date: "Date",
    genre: "Genre",
    copyright: "Copyright",
    writing_application: "Application",
    writing_library: "Bibliothèque",
  };

  function tagLabel(key: string): string {
    return TAG_LABELS[key.toLowerCase()] ?? key;
  }

  function tagValue(key: string, val: string): string {
    if (key.toLowerCase() === "creation_time") {
      const d = new Date(val);
      if (!Number.isNaN(d.getTime())) return d.toLocaleString("fr-FR");
    }
    return val;
  }

  let tagLines = $derived(
    Object.entries(file.format_tags ?? {})
      .map(([key, val]) => ({ key: tagLabel(key), val: tagValue(key, val) }))
      .filter((t) => t.val),
  );

  // Chapitres effectifs : ceux édités à la main s'il y en a, sinon ceux de la source.
  let chapterList = $derived(effectiveChapters(file));
  let chaptersEdited = $derived(hasChapterEdits(file));
  let canEditChapters = $derived(!!onchapters && file.status === "ready");

  /** « 1:02:03 » / « 12:03 » */
  function formatTimecode(secs: number): string {
    const t = Math.max(0, Math.floor(secs));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const sec = t % 60;
    const mm = String(m).padStart(2, "0");
    const ss = String(sec).padStart(2, "0");
    return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
  }

  // Détection AV1 / HEVC. `copyHint` : le codec détecté (pastille du titre, toujours affichée).
  // `copyAlert` : le même indice filtré par les réglages (Paramètres › Notifications) — il pilote
  // le bandeau ; il est vide si le codec est désactivé, hors portée « faible débit », ou bandeau coupé.
  let copyHint = $derived(computeCopyHint(file));
  let copyAlert = $derived(
    appearance.codecAlert.infoBanner ? computeCopyAlert(file, appearance.codecAlert) : NO_COPY_HINT,
  );

  let containerLine = $derived(file.container ?? "");
  let globalBitrate = $derived(formatBitrate(file.bit_rate));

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
  data-surface="modal"
  use:draggable={{
    handle: ".titlebar",
    ignoreFrom: "button",
    resizable: { minWidth: 320, minHeight: 200 },
  }}
>
  <!-- Barre de titre -->
  <div class="titlebar">
    <div class="titlebar-left">
      <div class="win-icon"><Info class="w-3.5 h-3.5" style="color:var(--color-accent);" /></div>
      <span class="win-title" title={file.filename}>{file.filename}</span>
    </div>
    {#if copyHint.codec}
      <span class="codec-chip" class:codec-chip--ok={fileVideoMode === "copy"}>{copyHint.codec}</span>
    {/if}
    <button class="win-btn win-btn--close" onclick={onclose} aria-label="Fermer">
      <X class="w-3.5 h-3.5" />
    </button>
  </div>

  <!-- Corps -->
  <div class="win-body">
    <!-- Bandeau codec efficace (AV1 / HEVC) : toujours visible, quel que soit le mode -->
    {#if copyAlert.codec}
      {#if fileVideoMode === "copy"}
        <div class="codec-banner codec-banner--ok" role="status">
          <ShieldCheck class="w-4 h-4 shrink-0" />
          <div class="codec-banner-text">
            <strong>{copyAlert.codec} détecté — mode copie actif</strong>
            <span>La vidéo est copiée telle quelle, sans recompression.</span>
          </div>
        </div>
      {:else if copyAlert.suggest}
        <div class="codec-banner codec-banner--warn" role="alert">
          <TriangleAlert class="w-4 h-4 shrink-0" />
          <div class="codec-banner-text">
            <strong>{copyAlert.codec} à faible débit — copie recommandée</strong>
            <span>{copyAlert.reason}</span>
            <span class="codec-banner-sub">
              {formatBitrate(copyAlert.bitrate)}{copyAlert.bpp != null ? ` · ${copyAlert.bpp.toFixed(3)} bit/px` : ""}
            </span>
          </div>
          <button type="button" class="codec-banner-btn" onclick={() => encoder.setVideoMode("copy")}>
            Passer en copie
          </button>
        </div>
      {:else}
        <div class="codec-banner codec-banner--info" role="status">
          <Info class="w-4 h-4 shrink-0" />
          <div class="codec-banner-text">
            <strong>{copyAlert.codec} détecté</strong>
            <span>Source déjà dans un codec moderne : le réencodage n'est utile que pour réduire la taille.</span>
          </div>
          <button type="button" class="codec-banner-btn" onclick={() => encoder.setVideoMode("copy")}>
            Passer en copie
          </button>
        </div>
      {/if}
    {/if}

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
      {#if containerLine || globalBitrate || file.hdr_format || file.color_space || dvLine}
        <div class="info-lines">
          {#if containerLine}
            <div class="info-line"><span class="info-label">Conteneur</span><span class="info-val" title={containerLine}>{containerLine}</span></div>
          {/if}
          {#if globalBitrate}
            <div class="info-line"><span class="info-label">Débit global</span><span>{globalBitrate}</span></div>
          {/if}
          {#if file.hdr_format}
            <div class="info-line"><span class="info-label">HDR</span><span>{file.hdr_format}</span></div>
          {/if}
          {#if file.color_space}
            <div class="info-line"><span class="info-label">Espace couleur</span><span>{file.color_space}</span></div>
          {/if}
          {#if dvLine}
            <div class="info-line"><span class="info-label">Dolby Vision</span><span class="info-val" title={dvLine}>{dvLine}</span></div>
            {#if dvBase}
              <div class="info-line"><span class="info-label">Base DV</span><span>{dvBase}</span></div>
            {/if}
          {/if}
        </div>
      {/if}
    </section>

    <!-- Vidéo source -->
    {#if videoLines.length}
      <section class="info-section">
        <span class="info-section-title"><Layers class="w-3 h-3 opacity-60" /> Vidéo source</span>
        <div class="info-lines">
          {#each videoLines as l}
            <div class="info-line">
              <span class="info-label">{l.key}</span>
              <span class="info-val" title={l.val}>{l.val}</span>
            </div>
          {/each}
        </div>
      </section>
    {/if}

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
            {#if s.codec_type === "audio"}
              {@const x = extraOf(s.index)}
              {@const ch = formatChannels(x)}
              {@const br = formatBitrate(x?.bit_rate)}
              {#if x?.profile && x.profile !== "LC"}
                <span class="info-stream-res">{x.profile}</span>
              {/if}
              {#if ch}<span class="info-stream-res">{ch}</span>{/if}
              {#if x?.sample_rate}
                <span class="info-stream-res">{(x.sample_rate / 1000).toString().replace(".", ",")} kHz</span>
              {/if}
              {#if br}<span class="info-stream-res">{br}</span>{/if}
            {:else if s.codec_type === "video"}
              {@const x = extraOf(s.index)}
              {#if x?.bit_depth}<span class="info-stream-res">{x.bit_depth} bits</span>{/if}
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
              {#if ext.offset_ms}
                <span class="info-stream-codec" title="Décalage de synchronisation">
                  {ext.offset_ms > 0 ? "+" : ""}{ext.offset_ms / 1000} s
                </span>
              {/if}
              <span class="info-stream-title truncate" title={ext.path}>
                {ext.path.split(/[\\/]/).pop()}
              </span>
            </div>
          {/each}
        </div>
      {/if}
    </section>

    <!-- Chapitres -->
    {#if chapterList.length || canEditChapters}
      <section class="info-section">
        <span class="info-section-title">
          <Bookmark class="w-3 h-3 opacity-60" /> Chapitres ({chapterList.length}){chaptersEdited ? " · édités" : ""}
          {#if canEditChapters}
            <button
              class="info-chapters-edit"
              onclick={() => { onchapters?.(file, position.x, position.y); onclose(); }}
              title="Renommer, supprimer ou générer des chapitres"
            >
              <Pencil class="w-3 h-3" /> Éditer
            </button>
          {/if}
        </span>
        {#if chapterList.length}
          <div class="info-chapters">
            {#each chapterList as c, i (i)}
              <div class="info-line info-chapter">
                <span class="info-label info-chapter-time">{formatTimecode(c.start_secs)}</span>
                <span class="info-val info-chapter-title" title={c.title || `Chapitre ${i + 1}`}>
                  {c.title || `Chapitre ${i + 1}`}
                </span>
              </div>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    <!-- Métadonnées globales -->
    {#if tagLines.length}
      <section class="info-section">
        <span class="info-section-title"><FileText class="w-3 h-3 opacity-60" /> Métadonnées</span>
        <div class="info-lines">
          {#each tagLines as t}
            <div class="info-line">
              <span class="info-label">{t.key}</span>
              <span class="info-val" title={t.val}>{t.val}</span>
            </div>
          {/each}
        </div>
      </section>
    {/if}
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
    height: 440px;
    max-height: 82vh;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6), 0 0 0 0.5px rgba(255, 255, 255, 0.04);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: info-in calc(0.12s * var(--motion-scale, 1)) cubic-bezier(0.2, 0, 0, 1.3) backwards;
  }
  @keyframes info-in {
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
  .win-btn--close:hover { background: #c42b1c; color: #fff; }

  /* ── Corps ────────────────────────────────────────────────────────── */
  .win-body {
    flex: 1;
    min-height: 0;
    padding: 8px 10px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
    scrollbar-width: thin;
    scrollbar-color: var(--color-border) transparent;
  }

  .info-section {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding-bottom: 8px;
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
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext);
  }

  /* Bandeau codec efficace */
  .codec-banner {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 7px 10px;
    border-radius: var(--radius-sm);
    font-size: var(--fs-xs);
    color: var(--color-text);
    border: 1px solid var(--bn-color);
    border-left-width: 4px;
    background: color-mix(in srgb, var(--bn-color) 14%, var(--color-surface));
  }
  .codec-banner > :global(svg) { color: var(--bn-color); margin-top: 1px; }
  .codec-banner--ok   { --bn-color: var(--color-success); }
  .codec-banner--warn { --bn-color: var(--color-warning); }
  .codec-banner--info { --bn-color: var(--color-accent); }
  .codec-banner-text { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
  .codec-banner-text strong { font-size: var(--fs-sm); color: var(--bn-color); }
  .codec-banner-text span { color: var(--color-subtext); font-size: var(--fs-xs); }
  .codec-banner-sub { font-family: var(--font-mono), monospace; }
  .codec-banner-btn {
    flex-shrink: 0;
    padding: 4px 10px;
    border: 1px solid var(--bn-color);
    border-radius: var(--radius-xs);
    background: var(--bn-color);
    color: var(--color-bg, #000);
    font-size: var(--fs-xs);
    font-weight: 700;
    cursor: pointer;
  }
  .codec-banner-btn:hover { filter: brightness(1.1); }

  /* Pastille codec dans la barre de titre */
  .codec-chip {
    flex-shrink: 0;
    padding: 1px 7px;
    border-radius: 999px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-warning);
    border: 1px solid var(--color-warning);
    background: color-mix(in srgb, var(--color-warning) 14%, transparent);
  }
  .codec-chip--ok {
    color: var(--color-success);
    border-color: var(--color-success);
    background: color-mix(in srgb, var(--color-success) 14%, transparent);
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
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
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
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1)), border-color calc(0.1s * var(--motion-scale, 1));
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
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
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
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .info-label { color: var(--color-subtext2, var(--color-subtext)); flex-shrink: 0; }
  .info-val {
    min-width: 0;
    color: var(--color-text);
    text-align: right;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Chapitres */
  .info-chapters {
    display: flex;
    flex-direction: column;
    gap: 3px;
    max-height: 150px;
    overflow-y: auto;
    padding-right: 2px;
  }
  .info-chapters-edit {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-accent);
    background: transparent;
    border: 1px solid color-mix(in srgb, var(--color-accent) 30%, transparent);
    border-radius: var(--radius-xs);
    cursor: pointer;
  }
  .info-chapters-edit:hover {
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
  }
  .info-chapter { justify-content: flex-start; }
  .info-chapter-time {
    min-width: 54px;
    font-variant-numeric: tabular-nums;
  }
  .info-chapter-title { text-align: left; flex: 1; }

  /* Nommage */
  .info-name-block {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .info-name-value {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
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
    flex-wrap: wrap;
    gap: 2px 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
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