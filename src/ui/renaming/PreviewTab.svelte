<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { formatSeasonEpisode } from "$lib/stores/naming";
  import type {
    CleanedName,
    TagId,
    TitleCaseMode,
    ResolutionCase,
    ProviderCase,
    SeasonEpisodeFormat,
    EpisodeOnlyFormat,
    YearFormat,
  } from "$lib/stores/types";
  import { TAG_LABELS } from "$lib/stores/naming";

  const TITLE_CASE_OPTIONS: { value: TitleCaseMode; label: string }[] = [
    { value: "original", label: "Original" },
    { value: "upper", label: "MAJUSCULES" },
    { value: "lower", label: "minuscules" },
    { value: "title", label: "Titre" },
  ];

  let {
    previewSeries,
    previewMovie,
    tagOrder,
    disabledTags,
    team,
    resCase,
    titleCase,
    seFormat,
    epFormat,
    japVer,
    codecFmt,
    sourceCase,
    webSourceFmt,
    tagSep,
    provCase,
    yearFormat,
  }: {
    previewSeries: string;
    previewMovie: string;
    tagOrder: TagId[];
    disabledTags: Set<TagId>;
    team: string;
    resCase: ResolutionCase;
    titleCase: TitleCaseMode;
    seFormat: SeasonEpisodeFormat;
    epFormat: EpisodeOnlyFormat;
    japVer: boolean;
    codecFmt: string;
    sourceCase: string;
    webSourceFmt: string;
    tagSep: string;
    provCase: ProviderCase;
    yearFormat: YearFormat;
  } = $props();

  // ── Test de nom en direct ──────────────────────────────────────────────────
  // Passe le nom brut collé dans `clean_filename` (backend Rust, donc avec la
  // liste actuelle des groupes de release) puis applique les réglages de
  // nommage courants. Aucun fichier n'a besoin d'être importé.

  let testInput = $state("");
  let testCleaned = $state<CleanedName | null>(null);
  let testError = $state("");
  let testLoading = $state(false);
  let testSeq = 0; // ignore les réponses obsolètes si l'utilisateur tape vite

  $effect(() => {
    const raw = testInput.trim();
    if (!raw) {
      testCleaned = null;
      testError = "";
      testLoading = false;
      return;
    }
    testLoading = true;
    const seq = ++testSeq;
    const timer = setTimeout(() => {
      invoke<CleanedName>("clean_filename", {
        raw,
        audioLangs: [],
        subLangs: [],
      })
        .then((r) => {
          if (seq !== testSeq) return;
          testCleaned = r;
          testError = "";
        })
        .catch((e) => {
          if (seq !== testSeq) return;
          testCleaned = null;
          testError = String(e);
        })
        .finally(() => {
          if (seq === testSeq) testLoading = false;
        });
    }, 200);
    return () => clearTimeout(timer);
  });

  // Nom final avec les réglages actuels (sans pistes : tag audio vide).
  // Dépend de `encoder.*` via getDisplayName, donc se met à jour si les
  // réglages changent pendant que l'onglet est ouvert.
  let testFinalName = $derived.by(() => {
    if (!testCleaned) return "";
    return encoder.getDisplayName({
      cleaned: testCleaned,
      output_name: "",
      path: "",
      filename: "",
      size_mb: 0,
      duration_secs: 0,
      fps: 0,
      audio_langs: [],
      sub_langs: [],
      streams: [],
      status: "ready",
      output_ext: ".mkv",
      sub_extract_status: "none",
      external_subs: [],
    });
  });

  let testFields = $derived(
    testCleaned
      ? [
          { key: "Titre", val: testCleaned.title },
          { key: "Année", val: testCleaned.year },
          { key: "Saison/Épisode", val: testCleaned.season_episode },
          { key: "Édition", val: testCleaned.edition },
          { key: "Résolution", val: testCleaned.resolution },
          { key: "Source", val: testCleaned.source },
          { key: "HDR", val: testCleaned.hdr },
          { key: "Provider", val: testCleaned.provider },
        ]
      : [],
  );
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Aperçu du nom</h2>
      <p class="section-desc">
        Nom de fichier généré avec les paramètres actuels sur un exemple fictif.
      </p>
    </div>
  </header>

  <!-- Test de nom en direct -->
  <div class="test-box">
    <div class="pnb-label">TEST DE NOM · COLLER UN NOM DE FICHIER BRUT</div>
    <input
      type="text"
      bind:value={testInput}
      placeholder="ex : [SubsPlease] Show Name - 05 (1080p) [ABCD1234].mkv"
      class="text-input"
      spellcheck="false"
      autocomplete="off"
    />

    {#if testError}
      <div class="test-error">{testError}</div>
    {:else if testCleaned}
      <div class="test-result" class:test-result--loading={testLoading}>
        <div class="pnb-label" style="margin-top:14px;">
          RÉSULTAT DE clean_filename
        </div>
        <div class="test-fields">
          {#each testFields as f}
            <div class="pp-row">
              <span class="pp-key">{f.key}</span>
              <span class="pp-val" class:pp-val--empty={!f.val}>{f.val || "—"}</span>
            </div>
          {/each}
        </div>

        <div class="pnb-label" style="margin-top:14px;">NOM SUGGÉRÉ (BACKEND)</div>
        <div class="pnb-name">{testCleaned.suggested || "—"}</div>

        <div class="pnb-label" style="margin-top:14px;">
          NOM FINAL · RÉGLAGES ACTUELS (SANS PISTES)
        </div>
        <div class="pnb-name">{testFinalName || "—"}</div>
      </div>
    {:else if testInput.trim() === ""}
      <p class="test-hint">
        Le résultat utilise la liste de groupes de release actuelle du
        backend : un groupe encore présent dans « Titre » n'est pas reconnu.
      </p>
    {/if}
  </div>

  <!-- Noms générés -->
  <div class="preview-name-box">
    <div class="pnb-label">SÉRIE · NOM GÉNÉRÉ</div>
    <div class="pnb-name">{previewSeries}</div>
    <div class="pnb-label" style="margin-top:14px;">FILM · AVEC ANNÉE</div>
    <div class="pnb-name">{previewMovie}</div>
  </div>

  <!-- Tags actifs/inactifs -->
  <div class="preview-tags-grid">
    {#each tagOrder as id}
      {@const disabled = disabledTags.has(id)}
      <div class="ptg-item {disabled ? 'ptg-item--off' : ''}">
        <span class="ptg-dot {disabled ? 'ptg-dot--off' : ''}"></span>
        <span class="ptg-name">{TAG_LABELS[id]}</span>
        {#if id === "team" && team}
          <span class="ptg-val">{team}</span>
        {/if}
      </div>
    {/each}
  </div>

  <!-- Récap des paramètres -->
  <div class="preview-params">
    <div class="pp-row">
      <span class="pp-key">Résolution</span>
      <span class="pp-val">{resCase === "upper" ? "1080P" : "1080p"}</span>
    </div>
    <div class="pp-row">
      <span class="pp-key">Casse titre</span>
      <span class="pp-val"
        >{TITLE_CASE_OPTIONS.find((o) => o.value === titleCase)?.label ??
          titleCase}</span
      >
    </div>
    <div class="pp-row">
      <span class="pp-key">S/E format</span>
      <span class="pp-val">{formatSeasonEpisode("S03E01", seFormat)}</span>
    </div>
    <div class="pp-row">
      <span class="pp-key">Épisode sans saison</span>
      <span class="pp-val">{formatSeasonEpisode("E1180", seFormat, epFormat)}</span>
    </div>
    <div class="pp-row">
      <span class="pp-key">(Japanese ver.)</span>
      <span class="pp-val">{japVer ? "Inclus" : "Exclus"}</span>
    </div>
    <div class="pp-row">
      <span class="pp-key">Codec</span>
      <span class="pp-val">{codecFmt}</span>
    </div>
    <div class="pp-row">
      <span class="pp-key">Source BluRay</span>
      <span class="pp-val"
        >{{ original: "BluRay", upper: "BLURAY", lower: "bluray" }[
          sourceCase
        ]}</span
      >
    </div>
    <div class="pp-row">
      <span class="pp-key">Source WEB</span>
      <span class="pp-val"
        >{{ "WEB-DL": "WEB-DL", WEBDL: "WEBDL", "Web-DL": "Web-DL" }[
          webSourceFmt
        ]}</span
      >
    </div>
    <div class="pp-row">
      <span class="pp-key">Séparateur</span>
      <span class="pp-val"
        >{{ " ": "Espace", ".": "Point", _: "Underscore" }[tagSep]}</span
      >
    </div>
    <div class="pp-row">
      <span class="pp-key">Provider</span>
      <span class="pp-val"
        >{{ original: "AMZN", upper: "AMZN", lower: "amzn", hidden: "Masqué" }[provCase]}</span
      >
    </div>
    <div class="pp-row">
      <span class="pp-key">Année film</span>
      <span class="pp-val">{yearFormat === "parentheses" ? "(2024)" : "2024"}</span>
    </div>
    {#if team}
      <div class="pp-row">
        <span class="pp-key">Team</span>
        <span class="pp-val">{team}</span>
      </div>
    {/if}
  </div>
</section>

<style>
  .content-section {
    padding: 28px 24px;
  }
  .section-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 24px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
  }
  .section-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 6px;
  }
  .section-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.6;
    max-width: 380px;
    margin: 0;
  }

  .test-box {
    padding: 18px 20px;
    border-radius: var(--radius-sm);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    margin-bottom: 20px;
  }
  .text-input {
    width: 100%;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    padding: 10px 12px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    color: var(--color-text);
    outline: none;
    transition: border-color calc(0.15s * var(--motion-scale, 1));
    box-sizing: border-box;
  }
  .text-input:focus {
    border-color: var(--color-accent);
  }
  .text-input::placeholder {
    color: var(--color-subtext2);
  }
  .test-result {
    transition: opacity calc(0.12s * var(--motion-scale, 1));
  }
  .test-result--loading {
    opacity: 0.6;
  }
  .test-fields {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  .test-hint {
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    line-height: 1.5;
    margin: 10px 0 0;
  }
  .test-error {
    margin-top: 12px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-danger);
    word-break: break-all;
  }
  .pp-val--empty {
    color: var(--color-subtext2);
    font-weight: 400;
  }

  .preview-name-box {
    padding: 18px 20px;
    border-radius: var(--radius-sm);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    margin-bottom: 20px;
  }
  .pnb-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    margin-bottom: 8px;
  }
  .pnb-name {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-text);
    line-height: 1.5;
    word-break: break-all;
  }

  .preview-tags-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 20px;
  }
  .ptg-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 9px;
    border-radius: var(--radius-full);
    border: 1px solid var(--color-border);
    background: var(--color-panel);
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    transition: opacity calc(0.15s * var(--motion-scale, 1));
  }
  .ptg-item--off {
    opacity: 0.35;
    text-decoration: line-through;
  }
  .ptg-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--color-accent);
    flex-shrink: 0;
  }
  .ptg-dot--off {
    background: var(--color-subtext2);
  }
  .ptg-name {
    font-size: var(--fs-xs);
  }
  .ptg-val {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    padding: 1px 5px;
    border-radius: 3px;
  }

  .preview-params {
    display: flex;
    flex-direction: column;
    gap: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  .pp-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 9px 14px;
    border-bottom: 1px solid var(--color-border);
  }
  .pp-row:last-child {
    border-bottom: none;
  }
  .pp-key {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }
  .pp-val {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-text);
  }
</style>