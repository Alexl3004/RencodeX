<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Users, Tag, Tv, Disc3 } from "@lucide/svelte";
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

  // ── Navigation clavier (flèches gauche / droite sur la barre d'onglets) ─────

  function onTabKeydown(e: KeyboardEvent) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = MODES.findIndex((m) => m.id === mode);
    const next = (i + (e.key === "ArrowRight" ? 1 : -1) + MODES.length) % MODES.length;
    mode = MODES[next].id;
    document.getElementById(`excl-tab-${mode}`)?.focus();
  }

  let active = $derived(MODES.find((m) => m.id === mode)!);
</script>

<div class="tab">
  <!-- ── En-tête ─────────────────────────────────────────────────────────── -->
  <header class="head">
    <div class="head-left">
      <div class="head-accent"></div>
      <div class="head-text">
        <h2>Exclusions</h2>
        <p>
          Éléments retirés du titre quand un fichier est analysé. Choisissez le
          type d'élément à gérer, puis ajoutez ceux qui manquent.
        </p>
      </div>
    </div>
  </header>

  <div
    class="mode-tabs"
    role="tablist"
    aria-label="Type d'exclusion"
    tabindex="-1"
    onkeydown={onTabKeydown}
  >
    {#each MODES as m (m.id)}
      {@const selected = mode === m.id}
      <button
        type="button"
        role="tab"
        id={`excl-tab-${m.id}`}
        aria-selected={selected}
        aria-controls="excl-panel"
        tabindex={selected ? 0 : -1}
        class="mode-tab"
        class:mode-tab--active={selected}
        onclick={() => (mode = m.id)}
      >
        <span class="mode-tab-icon"><m.icon class="ico" /></span>
        <span class="mode-tab-text">
          <span class="mode-tab-label">
            {m.label}
            {#if !loading && counts[m.id] > 0}
              <span class="mode-tab-badge" title="Ajouts personnalisés">+{counts[m.id]}</span>
            {/if}
          </span>
          <span class="mode-tab-sample">{m.sample}</span>
        </span>
      </button>
    {/each}
  </div>

  <div id="excl-panel" role="tabpanel" aria-labelledby={`excl-tab-${mode}`}>
    {#if loading}
      <div class="skeleton-rows" role="status" aria-label="Chargement de la liste">
        {#each [72, 55, 84, 63, 48] as w}
          <span class="skeleton" style="height: 28px; width: {w}%;" aria-hidden="true"></span>
        {/each}
      </div>
    {:else if loadError}
      <div class="info-callout info-callout--error">
        Impossible de charger la liste : {loadError}
        <button type="button" class="link-btn" onclick={load}>Réessayer</button>
      </div>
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
  :global(.ico) {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }

  /* ── Barre d'onglets ── */
  .mode-tabs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }
  .mode-tab {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    min-width: 0;
    padding: 10px 12px;
    text-align: left;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    background: var(--color-panel);
    color: var(--color-subtext);
    cursor: pointer;
    transition: background calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .mode-tab:hover {
    border-color: var(--color-subtext);
    color: var(--color-text);
  }
  .mode-tab:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 30%, transparent);
  }
  .mode-tab--active {
    border-color: var(--color-subtext);
    background: var(--color-panel2);
    color: var(--color-text);
  }
  .mode-tab-icon {
    display: inline-flex;
    margin-top: 1px;
    color: var(--color-subtext);
  }
  .mode-tab--active .mode-tab-icon {
    color: var(--color-accent);
  }
  .mode-tab-text {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  .mode-tab-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
  }
  .mode-tab-badge {
    margin-left: 4px;
    padding: 0 5px;
    border-radius: var(--radius-full);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 400;
    line-height: 14px;
    color: var(--color-subtext);
  }
  .mode-tab-sample {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @media (max-width: 720px) {
    .mode-tabs {
      grid-template-columns: 1fr;
    }
  }

  /* ── États chargement / erreur ── */
  .info-callout {
    padding: 10px 12px;
    border-radius: var(--radius-sm);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.5;
  }
  .info-callout--error {
    border-color: var(--color-danger);
    color: var(--color-danger);
  }
  .link-btn {
    margin-left: 8px;
    background: none;
    border: none;
    padding: 0;
    color: var(--color-text);
    text-decoration: underline;
    cursor: pointer;
    font-size: inherit;
  }
</style>