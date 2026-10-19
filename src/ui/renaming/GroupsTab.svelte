<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Users, Tag, Tv, Disc3 } from "@lucide/svelte";
  import { Button, Note, Segmented, SettingGroup, SettingPage, SettingRow } from "$components/base";
  import { onMount } from "svelte";
  import ExclusionList, {
    type ExclusionConfig,
  } from "./ExclusionList.svelte";
  import SourceList, { type Sources } from "./SourceList.svelte";

  // ── Types & état ────────────────────────────────────────────────────────────

  type KnownGroups = { builtin: string[]; custom: string[] };
  type Toggleable = { builtin: string[]; custom: string[]; disabled: string[] };
  type Mode = "groups" | "tags" | "providers" | "sources";

  let mode = $state<Mode>("groups");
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
  // propre composant et partage cet état pour le badge de l'onglet.
  let sData = $state<Sources>({ builtin: [], custom: [], disabled: [], aliases: {} });

  // ── Configuration des trois onglets ─────────────────────────────────────────
  // Une seule source de vérité pour les libellés : le composant de liste est
  // identique pour les trois types, seuls le texte et les commandes changent.

  const MODES: {
    id: Mode;
    label: string;
    icon: typeof Users;
    sample: string;
    /** Absent pour « sources » (rendu par SourceList). */
    config?: ExclusionConfig;
  }[] = [
    {
      id: "groups",
      label: "Groupes de release",
      icon: Users,
      sample: "SubsPlease, YIFY…",
      config: {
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
    },
    {
      id: "tags",
      label: "Tags techniques",
      icon: Tag,
      sample: "x264, MULTI, REMUX…",
      config: {
        singular: "tag",
        plural: "tags",
        placeholder: "ex : DUAL, SUBBED…",
        maxLen: 40, // miroir de MAX_CUSTOM_TECH_TAG_LEN côté Rust
        rule: "Le tag est retiré partout dans le nom, à condition de former un mot entier.",
        note: "DUAL est retiré de Film.DUAL.1080p, mais DUALITY n'est pas touché.",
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
    },
    {
      id: "providers",
      label: "Providers",
      icon: Tv,
      sample: "AMZN, NF, ATVP…",
      config: {
        singular: "provider",
        plural: "providers",
        placeholder: "ex : MAX, PARA, VIKI…",
        maxLen: 15, // miroir de MAX_CUSTOM_PROVIDER_LEN côté Rust
        rule: "Le sigle de la plateforme est retiré partout dans le nom, à condition de former un mot entier.",
        note: "MAX est retiré de Show.S01E01.MAX.WEB-DL, mais MAXIME n'est pas touché.",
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
    },
    {
      id: "sources",
      label: "Sources",
      icon: Disc3,
      sample: "WEB-DL, BluRay, Remux…",
    },
  ];

  let counts = $derived({
    groups: gCustom.length,
    tags: tCustom.length,
    providers: pCustom.length,
    sources: sData.custom.length,
  });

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

  let active = $derived(MODES.find((m) => m.id === mode)!);
</script>

<SettingPage
  title="Exclusions"
  description="Éléments retirés du titre quand un fichier est analysé. Choisissez le type d'élément à gérer, puis ajoutez ceux qui manquent."
>
  <SettingGroup title="Type d'élément">
    <SettingRow title="Éléments à gérer" description="Exemples : {active.sample}">
      <Segmented
        options={MODES.map((m) => ({
          id: m.id,
          label: m.label,
          hint: !loading && counts[m.id] > 0 ? `+${counts[m.id]}` : undefined,
        }))}
        value={mode}
        onchange={(id) => (mode = id)}
        label="Type d'exclusion"
      />
    </SettingRow>
  </SettingGroup>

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
    {#key mode}
      {#if mode === "groups"}
        <ExclusionList config={active.config!} builtin={gBuiltin} bind:custom={gCustom} />
      {:else if mode === "tags"}
        <ExclusionList
          config={active.config!}
          builtin={tBuiltin}
          bind:custom={tCustom}
          bind:disabled={tDisabled}
        />
      {:else if mode === "providers"}
        <ExclusionList
          config={active.config!}
          builtin={pBuiltin}
          bind:custom={pCustom}
          bind:disabled={pDisabled}
        />
      {:else}
        <SourceList bind:data={sData} />
      {/if}
    {/key}
  {/if}
</SettingPage>
