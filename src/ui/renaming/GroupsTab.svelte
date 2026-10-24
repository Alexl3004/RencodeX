<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Button, Note, SettingGroup, SettingPage, TabView } from "#components/base";
  import { WINDOW_TABS } from "#lib/ui/windowTabs";
  import { onMount } from "svelte";
  import ExclusionList, {
    type ExclusionConfig,
  } from "./ExclusionList.svelte";
  import SourceList, { type Sources } from "./SourceList.svelte";

  // ── Types & état ────────────────────────────────────────────────────────────

  type KnownGroups = { builtin: string[]; custom: string[] };
  type Toggleable = { builtin: string[]; custom: string[]; disabled: string[] };
  type ListMode = "groups" | "tags" | "providers";

  let loading = $state(true);
  let loadError = $state("");

  let gBuiltin = $state<string[]>([]);
  let gCustom = $state<string[]>([]);

  let tBuiltin = $state<string[]>([]);
  let tCustom = $state<string[]>([]);
  let tDisabled = $state<string[]>([]);

  let pBuiltin = $state<string[]>([]);
  let pCustom = $state<string[]>([]);
  let pDisabled = $state<string[]>([]);

  // Les sources ont un modèle différent (libellé + alias) : SourceList a son
  // propre composant et partage cet état avec cette page (chargé par get_sources).
  let sData = $state<Sources>({ builtin: [], custom: [], disabled: [], aliases: {} });

  // ── Configuration des trois listes ──────────────────────────────────────────
  // Une seule source de vérité pour les textes : le composant de liste est
  // identique pour les trois types, seuls le texte et les commandes changent.
  // Les libellés d'onglet viennent de WINDOW_TABS ; « Sources » est rendu par SourceList.
  // `note` n'est renseignée que si elle apporte plus que la règle et l'exemple
  // (tags / providers : le cas « mot entier » est déjà dit par la règle).

  const CONFIGS: Record<ListMode, ExclusionConfig> = {
    groups: {
      singular: "groupe",
      plural: "groupes",
      placeholder: "ex : MonGroupe, Kizuna…",
      maxLen: 40, // miroir de MAX_CUSTOM_GROUP_LEN côté Rust
      rule: "Le nom du groupe est retiré quand il termine le nom du fichier.",
      note: "Reconnu après un tiret ou un codec (BluRay-MonGroupe, x264-MonGroupe).",
      example: {
        before: [
          { text: "Show.S01E01.1080p.BluRay" },
          { text: "-MonGroupe", removed: true },
        ],
        after: "Show S01E01 1080p BluRay",
      },
      addCmd: "add_custom_group",
      removeCmd: "remove_custom_group",
      stripBrackets: true,
    },
    tags: {
      singular: "tag",
      plural: "tags",
      placeholder: "ex : DUAL, SUBBED…",
      maxLen: 40, // miroir de MAX_CUSTOM_TECH_TAG_LEN côté Rust
      rule: "Le tag est retiré partout dans le nom, à condition de former un mot entier (DUALITY n'est pas touché).",
      example: {
        before: [
          { text: "Film.2010." },
          { text: "DUAL", removed: true },
          { text: ".1080p.BluRay" },
        ],
        after: "Film 2010 1080p BluRay",
      },
      addCmd: "add_custom_tech_tag",
      removeCmd: "remove_custom_tech_tag",
      toggleCmd: "set_tech_tag_enabled",
    },
    providers: {
      singular: "provider",
      plural: "providers",
      placeholder: "ex : MAX, PARA, VIKI…",
      maxLen: 15, // miroir de MAX_CUSTOM_PROVIDER_LEN côté Rust
      rule: "Le sigle de la plateforme est retiré partout dans le nom, à condition de former un mot entier (MAXIME n'est pas touché).",
      example: {
        before: [
          { text: "Show.S01E01.1080p." },
          { text: "MAX", removed: true },
          { text: ".WEB-DL" },
        ],
        after: "Show S01E01 1080p WEB-DL",
      },
      addCmd: "add_custom_provider",
      removeCmd: "remove_custom_provider",
      toggleCmd: "set_provider_enabled",
    },
  };

  const TABS = WINDOW_TABS["renaming-exclusions"];

  // ── Chargement ──────────────────────────────────────────────────────────────

  async function load() {
    loading = true;
    loadError = "";
    try {
      const [groups, tags, providers, sources] = await Promise.all([
        invoke<KnownGroups>("get_known_groups"),
        invoke<Toggleable>("get_tech_tags"),
        invoke<Toggleable>("get_providers"),
        invoke<Sources>("get_sources"),
      ]);
      gBuiltin = groups.builtin;
      gCustom = groups.custom;
      tBuiltin = tags.builtin;
      tCustom = tags.custom;
      tDisabled = tags.disabled;
      pBuiltin = providers.builtin;
      pCustom = providers.custom;
      pDisabled = providers.disabled;
      sData = sources;
    } catch (e) {
      loadError = String(e);
    } finally {
      loading = false;
    }
  }

  onMount(load);
</script>

<!-- Un panneau par type. Les panneaux restent montés (TabView) : le filtre de chaque liste survit au changement d'onglet. -->
{#snippet tabGroups()}
  <ExclusionList config={CONFIGS.groups} builtin={gBuiltin} bind:custom={gCustom} />
{/snippet}
{#snippet tabTags()}
  <ExclusionList config={CONFIGS.tags} builtin={tBuiltin} bind:custom={tCustom} bind:disabled={tDisabled} />
{/snippet}
{#snippet tabProviders()}
  <ExclusionList config={CONFIGS.providers} builtin={pBuiltin} bind:custom={pCustom} bind:disabled={pDisabled} />
{/snippet}
{#snippet tabSources()}
  <SourceList bind:data={sData} />
{/snippet}

<SettingPage
  title="Exclusions"
  description="Éléments retirés du titre quand un fichier est analysé. Un onglet par type : ajoutez ceux qui manquent."
>
  {#if loading}
    <SettingGroup title="Chargement" padded>
      <div class="skeleton-rows" role="status" aria-label="Chargement de la liste">
        {#each [72, 55, 84, 63, 48] as w}
          <span class="skeleton" style="height: 28px; width: {w}%;" aria-hidden="true"></span>
        {/each}
      </div>
    </SettingGroup>
  {:else if loadError}
    <Note tone="warn">
      Impossible de charger la liste : {loadError}
      <Button size="sm" onclick={load}>Réessayer</Button>
    </Note>
  {:else}
    <TabView
      label="Types d'exclusion"
      tabs={[
        { ...TABS[0], content: tabGroups },
        { ...TABS[1], content: tabTags },
        { ...TABS[2], content: tabProviders },
        { ...TABS[3], content: tabSources },
      ]}
    />
  {/if}
</SettingPage>
