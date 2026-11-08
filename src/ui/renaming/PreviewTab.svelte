<script lang="ts">
  import { Badge, Field, Note, SettingGroup, SettingPage, SettingRow, TabView } from "#components/base";
  import { WINDOW_TABS } from "#lib/ui/windowTabs";
  import { invoke } from "@tauri-apps/api/core";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { formatSeasonEpisode } from "#lib/stores/naming";
  import type {
    CleanedName,
    TagId,
    TitleCaseMode,
    ResolutionCase,
    ProviderCase,
    SeasonEpisodeFormat,
    EpisodeOnlyFormat,
    YearFormat,
  } from "#lib/stores/types";
  import { TAG_LABELS } from "#lib/stores/naming";

  const TITLE_CASE_OPTIONS: { value: TitleCaseMode; label: string }[] = [
    { value: "original", label: "Original" },
    { value: "upper", label: "MAJUSCULES" },
    { value: "lower", label: "minuscules" },
    { value: "title", label: "Titre" },
  ];

  let {
    previewSeries,
    previewMovie,
    previewSource = "",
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
    /** Origine de l'aperçu : nom du fichier sélectionné, ou mention de l'exemple neutre. */
    previewSource?: string;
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

  /** Onglet ouvert par défaut : « Noms générés » (l'aperçu), pas le bac à sable « Test ». */
  let activeTab = $state("names");

  let testInput = $state("");
  let testCleaned = $state<CleanedName | null>(null);
  let testError = $state("");
  let testLoading = $state(false);
  let testSeq = 0; // ignore les réponses obsolètes si l'utilisateur tape vite

  $effect(() => {
    const raw = testInput.trim();
    const videoCodec = encoder.videoCodec;   // lu hors du timer : le nom suggéré suit le codec choisi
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
        videoCodec,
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

{#snippet tabTest()}
  <SettingGroup
    title="Tester un nom de fichier brut"
    description="Collez un nom de fichier : le résultat utilise la liste de groupes de release actuelle du backend."
  >
    <SettingRow title="Nom de fichier brut" for="pv-test-input" stacked>
      <Field
        id="pv-test-input"
        size="lg"
        mono
        class="w-full"
        bind:value={testInput}
        placeholder="ex : [SubsPlease] Show Name - 05 (1080p) [ABCD1234].mkv"
        spellcheck="false"
        autocomplete="off"
      />
      {#snippet below()}
        {#if testError}
          <p class="test-error font-mono" role="alert">{testError}</p>
        {:else if testInput.trim() === ""}
          <Note>Un groupe encore présent dans « Titre » n'est pas reconnu : ajoutez-le dans Nommage › Mots exclus du nom.</Note>
        {/if}
      {/snippet}
    </SettingRow>
  </SettingGroup>

  {#if testCleaned && !testError}
    <SettingGroup title="Résultat de clean_filename" class={testLoading ? "opacity-60" : ""}>
      {#each testFields as f (f.key)}
        <SettingRow title={f.key}>
          <span class={["val font-mono", !f.val && "val--empty"]}>{f.val || "—"}</span>
        </SettingRow>
      {/each}
      <SettingRow title="Nom suggéré (backend)" stacked>
        <div class="name font-mono">{testCleaned.suggested || "—"}</div>
      </SettingRow>
      <SettingRow title="Nom final" description="Réglages actuels, sans pistes." stacked>
        <div class="name font-mono">{testFinalName || "—"}</div>
      </SettingRow>
    </SettingGroup>
  {/if}
{/snippet}

{#snippet tabNames()}
  <SettingGroup title="Noms générés">
    <SettingRow title="Série" description={previewSource} stacked>
      <div class="name font-mono">{previewSeries}</div>
    </SettingRow>
    <SettingRow title="Film" description="Avec l'année." stacked>
      <div class="name font-mono">{previewMovie}</div>
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Tags actifs" description="Les tags désactivés sont barrés." padded>
    <div class="tags">
      {#each tagOrder as id (id)}
        {@const disabled = disabledTags.has(id)}
        <Badge tone={disabled ? "off" : "on"} class={disabled ? "tag--off" : ""}>
          {TAG_LABELS[id]}{#if id === "team" && team}<span class="tag-val font-mono">{team}</span>{/if}
        </Badge>
      {/each}
    </div>
  </SettingGroup>

  <SettingGroup title="Réglages appliqués">
    <SettingRow title="Résolution"><span class="val font-mono">{resCase === "upper" ? "1080P" : "1080p"}</span></SettingRow>
    <SettingRow title="Casse titre">
      <span class="val">{TITLE_CASE_OPTIONS.find((o) => o.value === titleCase)?.label ?? titleCase}</span>
    </SettingRow>
    <SettingRow title="S/E format"><span class="val font-mono">{formatSeasonEpisode("S03E01", seFormat)}</span></SettingRow>
    <SettingRow title="Épisode sans saison">
      <span class="val font-mono">{formatSeasonEpisode("E1180", seFormat, epFormat)}</span>
    </SettingRow>
    <SettingRow title="(Japanese ver.)"><span class="val">{japVer ? "Inclus" : "Exclus"}</span></SettingRow>
    <SettingRow title="Codec"><span class="val font-mono">{codecFmt}</span></SettingRow>
    <SettingRow title="Source BluRay">
      <span class="val font-mono">{{ original: "BluRay", upper: "BLURAY", lower: "bluray" }[sourceCase]}</span>
    </SettingRow>
    <SettingRow title="Source WEB">
      <span class="val font-mono">{{ "WEB-DL": "WEB-DL", WEBDL: "WEBDL", "Web-DL": "Web-DL" }[webSourceFmt]}</span>
    </SettingRow>
    <SettingRow title="Séparateur">
      <span class="val">{{ " ": "Espace", ".": "Point", _: "Underscore" }[tagSep]}</span>
    </SettingRow>
    <SettingRow title="Provider">
      <span class="val font-mono">{{ original: "AMZN", upper: "AMZN", lower: "amzn", hidden: "Masqué" }[provCase]}</span>
    </SettingRow>
    <SettingRow title="Année film"><span class="val font-mono">{yearFormat === "parentheses" ? "(2024)" : "2024"}</span></SettingRow>
    {#if team}
      <SettingRow title="Team"><span class="val font-mono">{team}</span></SettingRow>
    {/if}
  </SettingGroup>
{/snippet}

<SettingPage title="Aperçu du nom" description="Nom de fichier généré avec les paramètres actuels, sur le fichier sélectionné (ou un exemple neutre si aucun).">
  <TabView
    label="Sections de l'aperçu"
    bind:active={activeTab}
    tabs={[
      { ...WINDOW_TABS["renaming-preview"][0], content: tabTest },
      { ...WINDOW_TABS["renaming-preview"][1], content: tabNames },
    ]}
  />
</SettingPage>

<style>
  .val { font-size: var(--fs-sm); color: var(--color-text); }
  .val--empty { color: var(--color-subtext2); }
  .name {
    width: 100%;
    padding: var(--sp-4) var(--sp-5);
    font-size: var(--fs-sm);
    line-height: 1.5;
    color: var(--color-text);
    word-break: break-all;
    background: var(--color-field);
    border: 1px solid var(--color-border2);
    border-radius: var(--r-ctl);
  }
  .test-error { margin: 0; font-size: var(--fs-xs); color: var(--color-danger); word-break: break-all; }
  .tags { display: flex; flex-wrap: wrap; gap: var(--sp-3); }
  .tags :global(.tag--off) { text-decoration: line-through; }
  .tag-val { margin-left: var(--sp-3); color: var(--color-subtext); }
</style>
