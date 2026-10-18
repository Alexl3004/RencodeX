<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { SEASON_EPISODE_FORMATS, EPISODE_ONLY_FORMATS } from "$lib/stores/naming";
  import type {
    TitleCaseMode,
    ResolutionCase,
    CodecFormat,
    SourceCase,
    WebSourceFormat,
    TagSeparator,
    ProviderCase,
    YearFormat,
  } from "$lib/stores/types";
  import {
    RotateCcw,
    Monitor,
    Type,
    Calendar,
    Film,
    Disc,
    Globe,
    Minus,
    Building,
    Languages,
    CalendarDays,
  } from "@lucide/svelte";

  let {
    previewSeries,
    previewMovie,
    resCase,
    titleCase,
    codecFmt,
    sourceCase,
    yearFormat,
    webSourceFmt,
    tagSep,
    provCase,
    seFormat,
    epFormat,
    japVer,
  }: {
    previewSeries: string;
    previewMovie: string;
    resCase: ResolutionCase;
    titleCase: TitleCaseMode;
    codecFmt: CodecFormat;
    sourceCase: SourceCase;
    yearFormat: YearFormat;
    webSourceFmt: WebSourceFormat;
    tagSep: TagSeparator;
    provCase: ProviderCase;
    seFormat: string;
    epFormat: string;
    japVer: boolean;
  } = $props();

  const TITLE_CASE_OPTIONS: { value: TitleCaseMode; label: string }[] = [
    { value: "original", label: "Original" },
    { value: "upper", label: "MAJUSCULES" },
    { value: "lower", label: "minuscules" },
    { value: "title", label: "Titre" },
  ];
</script>

<div class="tab">
  <header class="head">
    <div class="head-left">
      <div class="head-accent"></div>
      <div class="head-text">
        <h2>Format</h2>
        <p>
          Personnalisez la casse et le format de chaque composant du nom de
          fichier.
        </p>
      </div>
    </div>
    <button
      type="button"
      class="btn btn--ghost"
      onclick={() => encoder.resetFormatOptions()}
      title="Remettre les options par défaut"
    >
      <RotateCcw class="ico" /> Valeurs par défaut
    </button>
  </header>

  <!-- Aperçu en direct -->
  <section class="card">
    <div class="card-title">Aperçu en direct</div>
    <div class="fp-rows">
      <div class="fp-row">
        <span class="fp-label">Série</span>
        <span class="fp-name">{previewSeries}</span>
      </div>
      <div class="fp-row">
        <span class="fp-label">Film</span>
        <span class="fp-name">{previewMovie}</span>
      </div>
    </div>
  </section>

  <!-- Grille des paramètres -->
  <div class="format-grid">
    <!-- Résolution -->
    <div class="format-card">
      <div class="format-card-header">
        <Monitor
          class="format-card-icon ico"
          aria-hidden="true"
        />
        <span class="format-card-label">Résolution</span>
      </div>
      <div class="format-card-options">
        {#each [["upper", "1080P"], ["lower", "1080p"]] as [val, preview]}
          <button
            type="button"
            class="opt-pill {resCase === val ? 'opt-pill--active' : ''}"
            onclick={() => encoder.setResolutionCase(val as ResolutionCase)}
            >{preview}</button
          >
        {/each}
      </div>
    </div>

    <!-- Titre -->
    <div class="format-card">
      <div class="format-card-header">
        <Type class="format-card-icon ico" aria-hidden="true" />
        <span class="format-card-label">Titre</span>
      </div>
      <div class="format-card-options">
        {#each TITLE_CASE_OPTIONS as opt}
          <button
            type="button"
            class="opt-pill {titleCase === opt.value ? 'opt-pill--active' : ''}"
            onclick={() => encoder.setTitleCase(opt.value)}>{opt.label}</button
          >
        {/each}
      </div>
    </div>

    <!-- Saison / Épisode -->
    <div class="format-card">
      <div class="format-card-header">
        <Calendar
          class="format-card-icon ico"
          aria-hidden="true"
        />
        <span class="format-card-label">S/E format</span>
      </div>
      <div class="format-card-options">
        {#each SEASON_EPISODE_FORMATS as f}
          <button
            type="button"
            class="opt-pill {seFormat === f.value ? 'opt-pill--active' : ''}"
            onclick={() => encoder.setSeasonEpisodeFormat(f.value)}
            >{f.label}</button
          >
        {/each}
      </div>
    </div>

    <!-- Épisode sans saison (ex: One Piece EP1180) -->
    <div class="format-card">
      <div class="format-card-header">
        <Calendar
          class="format-card-icon ico"
          aria-hidden="true"
        />
        <span
          class="format-card-label"
          title="Format utilisé quand aucune saison n'est détectée dans le nom source (ex : « One Piece EP1180 »). N'affecte jamais les fichiers où une saison a été reconnue (format S/E ci-dessus)."
          >Épisode sans saison</span
        >
      </div>
      <div class="format-card-options">
        {#each EPISODE_ONLY_FORMATS as f}
          <button
            type="button"
            class="opt-pill {epFormat === f.value ? 'opt-pill--active' : ''}"
            onclick={() => encoder.setEpisodeFormat(f.value)}
            >{f.label}</button
          >
        {/each}
      </div>
    </div>

    <!-- Codec vidéo -->
    <div class="format-card">
      <div class="format-card-header">
        <Film class="format-card-icon ico" aria-hidden="true" />
        <span class="format-card-label">Codec vidéo</span>
      </div>
      <div class="format-card-options">
        {#each ["H265", "H.265", "HEVC"] as const as val}
          <button
            type="button"
            class="opt-pill {codecFmt === val ? 'opt-pill--active' : ''}"
            onclick={() => encoder.setCodecFormat(val as CodecFormat)}
            >{val}</button
          >
        {/each}
      </div>
    </div>

    <!-- Source BluRay -->
    <div class="format-card">
      <div class="format-card-header">
        <Disc class="format-card-icon ico" aria-hidden="true" />
        <span
          class="format-card-label"
          title="Casse appliquée à toutes les sources hors WEB : BluRay, Remux, HDTV… et sources personnalisées"
          >Autres sources</span
        >
      </div>
      <div class="format-card-options">
        {#each [["original", "BluRay"], ["upper", "BLURAY"], ["lower", "bluray"]] as [val, preview]}
          <button
            type="button"
            class="opt-pill {sourceCase === val ? 'opt-pill--active' : ''}"
            onclick={() => encoder.setSourceCase(val as SourceCase)}
            >{preview}</button
          >
        {/each}
      </div>
    </div>

    <!-- Source WEB -->
    <div class="format-card">
      <div class="format-card-header">
        <Globe class="format-card-icon ico" aria-hidden="true" />
        <span
          class="format-card-label"
          title="Format des sources WEB-DL, WEBRip et WEB. Les sources personnalisées (ex : WEB-HR) ne sont pas concernées."
          >Source WEB</span
        >
      </div>
      <div class="format-card-options">
        {#each [["WEB-DL", "WEB-DL"], ["WEBDL", "WEBDL"], ["Web-DL", "Web-DL"]] as const as [val, preview]}
          <button
            type="button"
            class="opt-pill {webSourceFmt === val ? 'opt-pill--active' : ''}"
            onclick={() => encoder.setWebSourceFormat(val as WebSourceFormat)}
            >{preview}</button
          >
        {/each}
      </div>
    </div>

    <!-- Séparateur -->
    <div class="format-card">
      <div class="format-card-header">
        <Minus class="format-card-icon ico" aria-hidden="true" />
        <span class="format-card-label">Séparateur</span>
      </div>
      <div class="format-card-options">
        {#each [[" ", "Espace"], [".", "Point"], ["_", "Underscore"]] as const as [val, preview]}
          <button
            type="button"
            class="opt-pill {tagSep === val ? 'opt-pill--active' : ''}"
            onclick={() => encoder.setTagSeparator(val as TagSeparator)}
            >{preview}</button
          >
        {/each}
      </div>
    </div>

    <!-- Provider -->
    <div class="format-card">
      <div class="format-card-header">
        <Building
          class="format-card-icon ico"
          aria-hidden="true"
        />
        <span class="format-card-label">Provider</span>
      </div>
      <div class="format-card-options">
        {#each [["upper", "AMZN"], ["lower", "amzn"], ["hidden", "Masqué"]] as const as [val, preview]}
          <button
            type="button"
            class="opt-pill {provCase === val ? 'opt-pill--active' : ''}"
            onclick={() => encoder.setProviderCase(val as ProviderCase)}
            >{preview}</button
          >
        {/each}
      </div>
    </div>

    <!-- (Japanese ver.) -->
    <div class="format-card">
      <div class="format-card-header">
        <Languages
          class="format-card-icon ico"
          aria-hidden="true"
        />
        <span class="format-card-label">(Japanese ver.)</span>
      </div>
      <div class="format-card-options">
        {#each [[true, "Inclure"], [false, "Exclu"]] as const as [val, preview]}
          <button
            type="button"
            class="opt-pill {japVer === val ? 'opt-pill--active' : ''}"
            onclick={() => encoder.setKeepJapaneseVer(val)}>{preview}</button
          >
        {/each}
      </div>
    </div>

    <!-- Année (films) -->
    <div class="format-card">
      <div class="format-card-header">
        <CalendarDays
          class="format-card-icon ico"
          aria-hidden="true"
        />
        <span class="format-card-label">Année (films)</span>
      </div>
      <div class="format-card-options">
        {#each [["parentheses", "(2024)"], ["plain", "2024"]] as const as [val, preview]}
          <button
            type="button"
            class="opt-pill {yearFormat === val ? 'opt-pill--active' : ''}"
            onclick={() => encoder.setYearFormat(val)}>{preview}</button
          >
        {/each}
      </div>
    </div>
  </div>
</div>

<style>
  .tab {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 20px 22px 28px;
    color: var(--color-text);
  }

  /* ── En-tête ───────────────────────────────────────────────────────────── */
  .head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
  }
  .head-left {
    display: flex;
    gap: 10px;
    min-width: 0;
  }
  .head-accent {
    width: 3px;
    border-radius: 2px;
    background: var(--color-accent);
    flex-shrink: 0;
  }
  h2 {
    margin: 0 0 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
  }
  .head-text p {
    margin: 0;
    font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--color-subtext);
    max-width: 64ch;
  }

  /* ── Cartes ────────────────────────────────────────────────────────────── */
  .card {
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .card-title {
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext);
  }

  .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    letter-spacing: 0.04em;
    padding: 6px 11px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition: all calc(0.12s * var(--motion-scale, 1));
  }
  .btn:hover:not(:disabled) {
    border-color: var(--color-subtext);
  }
  .btn--ghost {
    background: transparent;
    color: var(--color-subtext);
  }
  :global(.ico) {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }

  /* ── Aperçu ────────────────────────────────────────────────────────────── */
  .fp-rows {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .fp-row {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: 7px 10px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
  }
  .fp-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    color: var(--color-subtext);
    flex-shrink: 0;
    width: 36px;
  }
  .fp-name {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
    word-break: break-all;
  }

  /* ── Grille de réglages ────────────────────────────────────────────────── */
  .format-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 10px;
  }
  .format-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-panel);
    transition: border-color calc(0.12s * var(--motion-scale, 1));
  }
  .format-card:hover {
    border-color: color-mix(in srgb, var(--color-subtext) 55%, var(--color-border));
  }
  .format-card-header {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  :global(.format-card-icon) {
    color: var(--color-subtext);
  }
  .format-card-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext);
  }
  .format-card-options {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .opt-pill {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    padding: 3px 10px;
    border-radius: var(--r-ctl);
    cursor: pointer;
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    white-space: nowrap;
    transition: all calc(0.12s * var(--motion-scale, 1));
  }
  .opt-pill:hover {
    color: var(--color-text);
  }
  .opt-pill--active {
    color: var(--color-text);
    background: var(--color-panel2);
    border-color: var(--color-subtext);
  }
  .opt-pill:focus-visible,
  .btn:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 30%, transparent);
  }
</style>
