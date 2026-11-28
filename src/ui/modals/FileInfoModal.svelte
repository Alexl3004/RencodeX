<script lang="ts">
  import type { AppFile, StreamExtra } from "#lib/stores/types";
  import { formatDuration, LANG_NAMES } from "#lib/stores/naming";
  import { formatSize } from "#lib/utils";
  import { formatBitrate, videoCodecLabel } from "#lib/inspector/infosModel";
  import { longClock } from "#lib/inspector/inspectorSummary";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { Button, Modal } from "#components/base";
  import { computeCopyHint, computeCopyAlert, NO_COPY_HINT } from "#lib/stores/files/copyHint";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { effectiveChapters, hasChapterEdits, renameChapter, chapterLabel } from "#lib/stores/encoding/chapterEdits";
  import ChapterTitleEdit from "../fileTable/ChapterTitleEdit.svelte";
  import {
    Info,
    Copy,
    Check,
    ShieldCheck,
    TriangleAlert,
  } from "@lucide/svelte";

  type Props = {
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
  };

  // Maquette L2-21 : fenêtre centrée de 720 px (la position du clic n'est plus utilisée).
  let { file, onclose }: Props = $props();

  // Mode vidéo effectif de ce fichier (préréglage propre, sinon réglages globaux).
  let fileVideoMode = $derived(encoder.settingsFor(file.preset_id).videoMode);
  let fileVideoCodec = $derived(encoder.settingsFor(file.preset_id).videoCodec);

  // ── Helpers ──────────────────────────────────────────────────────────────
  function langLabel(code: string): string {
    if (!code || code === "und") return "Indéterminée";
    return LANG_NAMES[code] ?? code.toUpperCase();
  }

  // ── Détails techniques (ffprobe) ─────────────────────────────────────────
  function extraOf(index: number): StreamExtra | undefined {
    return file.stream_extras?.find((e) => e.index === index);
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
  let canEditChapters = $derived(file.status === "ready");
  const renameChap = (i: number, title: string) =>
    encoder.setFileChapters(file.path, renameChapter(chapterList, i, title));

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
    appearance.codecAlert.infoBanner ? computeCopyAlert(file, appearance.codecAlert, fileVideoCodec) : NO_COPY_HINT,
  );

  let containerLine = $derived(file.container ?? "");
  /** « Informations — S01E22 » : l'épisode s'il est connu, sinon rien (le nom est dans « Emplacement »). */
  let heading = $derived(file.cleaned?.season_episode ? `Informations — ${file.cleaned.season_episode}` : "Informations");
  /** Lignes « Vidéo source » groupées comme la maquette ; aucune donnée perdue (profil, plage, balayage, débit). */
  let videoRows = $derived.by(() => {
    if (!videoStream) return [];
    const x = videoExtra;
    const lvl = formatLevel(videoStream.codec_name, x?.level);
    const prof = x?.profile ? ` ${x.profile}${lvl ? `@L${lvl}` : ""}` : "";
    const res = [videoStream.width && videoStream.height ? `${videoStream.width}×${videoStream.height}` : "", x?.display_aspect_ratio && x.display_aspect_ratio !== "0:1" ? x.display_aspect_ratio : ""].filter(Boolean).join(" · ");
    return [
      { key: "Codec", val: `${videoCodecLabel(videoStream.codec_name)}${prof}` },
      { key: "Résolution", val: res },
      { key: "Images/s", val: file.fps ? file.fps.toFixed(3).replace(/\.?0+$/, "").replace(".", ",") : "" },
      { key: "Espace couleur", val: [file.color_space ? file.color_space.toUpperCase().replace(/^BT(\d)/, "BT.$1") : "", x?.pix_fmt, x?.bit_depth ? `${x.bit_depth} bits` : ""].filter(Boolean).join(" · ") },
      { key: "Plage", val: formatRange(x?.color_range) },
      { key: "Balayage", val: formatScan(x?.field_order) === "Entrelacé" ? "Entrelacé" : "" },
      { key: "Débit vidéo", val: formatBitrate(x?.bit_rate) },
      { key: "HDR", val: `${file.hdr_format || "Non"} · Dolby Vision ${dvLine ? "oui" : "non"}` },
    ].filter((l) => l.val);
  });
  const TYPE_LABEL: Record<string, string> = { video: "Vidéo", audio: "Audio", subtitle: "Sous-titres", attachment: "Pièce jointe", data: "Données" };
  function trackCodec(s: (typeof file.streams)[number]): string {
    const x = extraOf(s.index);
    const c = s.codec_name === "h264" ? "H.264" : s.codec_name === "hevc" ? "H.265" : (s.codec_name?.toUpperCase() ?? "?");
    return s.codec_type === "audio" && x?.profile && !c.includes(x.profile.toUpperCase()) ? `${c} ${x.profile}` : c;
  }
  function trackDetails(s: (typeof file.streams)[number]): string {
    const x = extraOf(s.index);
    if (s.codec_type === "video") return [s.width && s.height ? `${s.width}×${s.height}` : "", file.fps ? `${file.fps.toFixed(3).replace(/\.?0+$/, "").replace(".", ",")} i/s` : "", x?.bit_depth ? `${x.bit_depth} bits` : ""].filter(Boolean).join(" · ");
    if (s.codec_type === "audio") return [formatChannels(x), x?.sample_rate ? `${(x.sample_rate / 1000).toString().replace(".", ",")} kHz` : "", formatBitrate(x?.bit_rate), x?.default_flag ? "défaut" : ""].filter(Boolean).join(" · ");
    if (s.codec_type === "subtitle") return [x?.default_flag ? "défaut" : "", x?.forced_flag ? "forcé" : "", x?.hearing_impaired_flag ? "SDH" : ""].filter(Boolean).join(" · ");
    return "";
  }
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

</script>

<Modal title={heading} icon={Info} size="lg" dim height={640} resizable={{ minWidth: 560, minHeight: 360 }} {onclose}>
  {#snippet headerActions()}
    {#if copyHint.codec}
      <span class="codec-chip" class:codec-chip--ok={fileVideoMode === "copy"}>{copyHint.codec}</span>
    {/if}
  {/snippet}

  <!-- Emplacement -->
  <section class="info-section">
    <h3 class="info-h">Emplacement</h3>
    <div class="info-rows">
      <div class="info-row"><span class="info-label">Nom original</span><span class="info-val info-val--wrap" title={file.filename}>{file.filename}</span></div>
      {#if finalName}
        <div class="info-row"><span class="info-label">Nom renommé</span><span class="info-val info-val--wrap" title="{finalName}{file.output_ext}">{finalName}{file.output_ext}</span></div>
      {/if}
      <div class="info-row info-row--gap">
        <span class="info-label">Dossier</span>
        <span class="info-val info-val--path" title={file.path}>{dirPath}</span>
        <Button variant="ghost" size="sm" class="info-link" onclick={copyPath} title="Copier le chemin complet du fichier">
          {#if copiedPath}<Check class="ico text-success" aria-hidden="true" /> Copié{:else}Copier le chemin complet{/if}
        </Button>
      </div>
    </div>
  </section>

  <!-- Caractéristiques | Vidéo source -->
  <section class="info-section info-cols">
    <div class="info-col">
      <h3 class="info-h">Caractéristiques</h3>
      <div class="info-rows">
        {#if containerLine}<div class="info-row"><span class="info-label">Conteneur</span><span class="info-val" title={containerLine}>{containerLine}</span></div>{/if}
        <div class="info-row"><span class="info-label">Taille</span><span class="info-val">{formatSize(file.size_mb)}</span></div>
        <div class="info-row"><span class="info-label">Durée</span><span class="info-val">{file.duration_secs > 0 ? longClock(file.duration_secs) : formatDuration(file.duration_secs)}</span></div>
        {#if globalBitrate}<div class="info-row"><span class="info-label">Débit global</span><span class="info-val">{globalBitrate}</span></div>{/if}
        {#if dvLine}
          <div class="info-row"><span class="info-label">Dolby Vision</span><span class="info-val" title={dvLine}>{dvLine}</span></div>
          {#if dvBase}<div class="info-row"><span class="info-label">Base DV</span><span class="info-val">{dvBase}</span></div>{/if}
        {/if}
      </div>
    </div>
    {#if videoRows.length}
      <div class="info-col">
        <h3 class="info-h">Vidéo source</h3>
        <div class="info-rows">
          {#each videoRows as l (l.key)}
            <div class="info-row"><span class="info-label">{l.key}</span><span class="info-val" title={l.val}>{l.val}</span></div>
          {/each}
        </div>
      </div>
    {/if}
  </section>

  <!-- Pistes : tableau # · Type · Langue · Codec · Détails · Titre ; sous-titres externes à la suite -->
  <section class="info-section">
    <div class="info-hrow"><h3 class="info-h">Pistes</h3><span class="info-aside">{file.streams.length} piste{file.streams.length > 1 ? "s" : ""}{file.external_subs?.length ? ` · ${file.external_subs.length} externe${file.external_subs.length > 1 ? "s" : ""}` : ""}</span></div>
    <div class="ttable" role="table" aria-label="Pistes du fichier">
      <div class="trow trow--head" role="row">
        <span role="columnheader">#</span><span role="columnheader">Type</span><span role="columnheader">Langue</span>
        <span role="columnheader">Codec</span><span role="columnheader">Détails</span><span role="columnheader">Titre</span>
      </div>
      {#each file.streams as s (s.index)}
        <div class="trow" role="row">
          <span role="cell" class="tdim">{s.index}</span>
          <span role="cell">{TYPE_LABEL[s.codec_type] ?? s.codec_type}</span>
          <span role="cell" class="tlang" title={langLabel(s.language)}>{s.codec_type === "video" ? "—" : (s.language || "und")}</span>
          <span role="cell">{trackCodec(s)}</span>
          <span role="cell" class="tdim tcut" title={trackDetails(s)}>{trackDetails(s) || "—"}</span>
          <span role="cell" class="tcut" title={s.title ?? ""}>{s.title || "—"}</span>
        </div>
      {/each}
      {#each file.external_subs ?? [] as ext (ext.path)}
        <div class="trow" role="row">
          <span role="cell" class="tdim">ext</span>
          <span role="cell">Sous-titres</span>
          <span role="cell" class="tlang" title={langLabel(ext.language)}>{ext.language || "und"}</span>
          <span role="cell">{ext.codec === "ass" ? "ASS" : "SRT"}</span>
          <span role="cell" class="tdim">{ext.offset_ms ? `décalage ${ext.offset_ms > 0 ? "+" : ""}${ext.offset_ms / 1000} s` : "externe"}</span>
          <span role="cell" class="tcut" title={ext.path}>{ext.path.split(/[\\/]/).pop()}</span>
        </div>
      {/each}
    </div>

    <!-- Codec efficace (AV1 / HEVC) : encart d'information sous les pistes -->
    {#if copyAlert.codec}
      <div class="codec-banner" class:codec-banner--ok={fileVideoMode === "copy"} class:codec-banner--warn={fileVideoMode !== "copy" && copyAlert.suggest} role="status">
        {#if fileVideoMode === "copy"}<ShieldCheck class="ico" aria-hidden="true" />{:else if copyAlert.suggest}<TriangleAlert class="ico" aria-hidden="true" />{:else}<Info class="ico" aria-hidden="true" />{/if}
        <div class="codec-banner-text">
          {#if fileVideoMode === "copy"}
            <strong>{copyAlert.codec} détecté — mode copie actif</strong>
            <span>La vidéo est copiée telle quelle, sans recompression.</span>
          {:else if copyAlert.suggest}
            <strong>{copyAlert.codec}{fileVideoCodec === "h264" ? " réencodé en H.264" : " à faible débit"} — copie recommandée</strong>
            <span>{copyAlert.reason}</span>
            <span class="codec-banner-sub">{formatBitrate(copyAlert.bitrate)}{copyAlert.bpp != null ? ` · ${copyAlert.bpp.toFixed(3)} bit/px` : ""}</span>
          {:else}
            <strong>{copyAlert.codec} détecté</strong>
            <span>Source déjà dans un codec moderne : le réencodage n'est utile que pour réduire la taille.</span>
          {/if}
        </div>
      </div>
    {/if}
  </section>

  <!-- Découpage du nom -->
  {#if cleanedFields.length}
    <section class="info-section">
      <h3 class="info-h">Découpage du nom</h3>
      <div class="info-rows">
        {#each cleanedFields as f (f.key)}
          <div class="info-row"><span class="info-label">{f.key}</span><span class="info-val" title={f.val}>{f.val}</span></div>
        {/each}
      </div>
    </section>
  {/if}

  <!-- Chapitres -->
  {#if chapterList.length}
    <section class="info-section">
      <div class="info-hrow">
        <h3 class="info-h">Chapitres ({chapterList.length}){chaptersEdited ? " · édités" : ""}</h3>
        {#if canEditChapters}<span class="info-aside">Double-clic sur un titre pour le renommer</span>{/if}
      </div>
      <div class="info-chapters">
        {#each chapterList as c, i (i)}
          <div class="info-row info-chapter">
            <span class="info-label info-chapter-time">{formatTimecode(c.start_secs)}</span>
            <ChapterTitleEdit title={c.title} placeholder={chapterLabel("", i)} editable={canEditChapters} onsave={(t) => renameChap(i, t)} />
          </div>
        {/each}
      </div>
    </section>
  {/if}

  <!-- Métadonnées globales -->
  {#if tagLines.length}
    <section class="info-section">
      <h3 class="info-h">Métadonnées</h3>
      <div class="info-rows">
        {#each tagLines as t (t.key)}
          <div class="info-row"><span class="info-label">{t.key}</span><span class="info-val" title={t.val}>{t.val}</span></div>
        {/each}
      </div>
    </section>
  {/if}

  {#snippet footer()}
    <span class="flex-1"></span>
    {#if copyAlert.codec && fileVideoMode !== "copy"}
      <Button size="md" variant="ghost" onclick={() => encoder.setVideoMode("copy")} title="Copier la vidéo telle quelle (réglage global)">
        <Copy class="ico" aria-hidden="true" /> Passer en copie
      </Button>
    {/if}
    <Button size="md" variant="secondary" onclick={onclose}>Fermer</Button>
  {/snippet}
</Modal>

<style>
  /* Maquette L2-21 : sections séparées par un filet, titres 12/600, libellés en colonne de 112 px. */
  .info-section { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-6) 0; border-bottom: 1px solid var(--color-border); }
  .info-section:first-child { padding-top: 0; }
  .info-section:last-child { border-bottom: none; padding-bottom: 0; }
  .info-h { margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .info-hrow { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-4); }
  .info-aside { font-size: var(--fs-xs); color: var(--color-subtext); }
  .info-cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-7); }
  .info-col { display: flex; flex-direction: column; gap: var(--sp-4); min-width: 0; }
  .info-rows { display: flex; flex-direction: column; gap: var(--sp-2); }
  .info-row { display: flex; align-items: baseline; gap: var(--sp-4); min-width: 0; font-size: var(--fs-xs); line-height: 1.5; }
  .info-row--gap { margin-top: var(--sp-5); }
  .info-label { flex: 0 0 7rem; color: var(--color-subtext); }
  .info-val { flex: 1 1 auto; min-width: 0; color: var(--color-text); user-select: text; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .info-val--wrap { white-space: normal; overflow-wrap: anywhere; }
  .info-val--path { direction: rtl; text-align: left; }
  .info-row :global(.btn.info-link) { flex: none; margin-left: auto; font-size: var(--fs-xs); font-weight: 400; color: var(--color-text); }

  /* Tableau des pistes : en-tête sur un cran de couche, une ligne par piste avec un filet fin. */
  .ttable { display: flex; flex-direction: column; min-width: 0; }
  .trow { display: grid; grid-template-columns: 1.5rem 5.5rem 5rem 7.5rem minmax(0, 1.6fr) minmax(0, 1fr); align-items: center; gap: var(--sp-4); min-height: 32px; padding: 0 var(--sp-4); font-size: var(--fs-xs); color: var(--color-text); border-bottom: 1px solid var(--row-line); }
  .trow:last-child { border-bottom: 0; }
  .trow--head { min-height: 28px; border-bottom: 0; border-radius: var(--r-ctl); background: var(--head-bg); color: var(--color-subtext); }
  .tdim { color: var(--color-subtext); }
  .tlang { font-weight: 600; }
  .tcut { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* Encart codec : un cran de couche, icône de couleur sémantique. */
  .codec-banner { display: flex; align-items: flex-start; gap: var(--sp-4); padding: var(--sp-5) var(--sp-5); border-radius: var(--r-ctl); background: var(--inspector-raise); font-size: var(--fs-xs); color: var(--color-text); }
  .codec-banner > :global(svg) { flex: none; margin-top: 1px; color: var(--color-subtext); }
  .codec-banner--ok > :global(svg) { color: var(--color-success); }
  .codec-banner--warn > :global(svg) { color: var(--color-warning); }
  .codec-banner-text { display: flex; flex-direction: column; gap: var(--sp-1); flex: 1; min-width: 0; }
  .codec-banner-text strong { font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .codec-banner-text span { color: var(--color-subtext); }
  .codec-banner-sub { font-variant-numeric: tabular-nums; }

  .codec-chip { flex-shrink: 0; padding: 0 var(--sp-2); font-size: var(--fs-xs); font-weight: 600; color: var(--color-warning); }
  .codec-chip--ok { color: var(--color-success); }

  .info-chapters { display: flex; flex-direction: column; gap: var(--sp-1); max-height: 12rem; overflow-y: auto; }
  .info-chapter-time { flex-basis: 4rem; font-variant-numeric: tabular-nums; }
</style>
