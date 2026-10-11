<script lang="ts">
  import { sidebarCollapsed } from "$lib/stores/app/sidebar.svelte";
  import SidebarToggle from "$components/SidebarToggle.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { navMemory } from "$lib/stores/app/nav.svelte";
  import { tick } from "svelte";
  import SettingsSearch from "$components/setting/SettingsSearch.svelte";
  import { searchRenaming, type RenamingEntry } from "$lib/stores/prefs/sectionsIndex";
  import { highlight } from "$lib/searchHighlight";
  import { Tag, AlignLeft, Users, Eye, ListFilter, Braces, Languages } from "@lucide/svelte";

  import TagsTab from "./TagsTab.svelte";
  import FormatTab from "./FormatTab.svelte";
  import TeamTab from "./TeamTab.svelte";
  import GroupsTab from "./GroupsTab.svelte";
  import PreviewTab from "./PreviewTab.svelte";
  import TemplateEditor from "./TemplateEditor.svelte";
  import LangTagsTab from "./LangTagsTab.svelte";

  let { onClose }: { onClose?: () => void } = $props();

  // ── Navigation ─────────────────────────────────────────────────────────────

  type SectionId = "tags" | "langtags" | "template" | "format" | "team" | "groups" | "preview";

  type SectionDef = { id: SectionId; label: string; icon: any; desc: string };
  type GroupDef   = { label: string; tabs: SectionDef[] };

  const GROUPS: GroupDef[] = [
    {
      label: "Règles",
      tabs: [
        { id: "tags",    label: "Tags",   icon: Tag,      desc: "Glisser · activer"  },
        { id: "langtags", label: "Langues", icon: Languages, desc: "VF · VFQ · VOSTFR…" },
        { id: "template", label: "Template", icon: Braces,  desc: "Nom libre · variables" },
        { id: "format",  label: "Format", icon: AlignLeft, desc: "Casse · séparateurs" },
        { id: "team",    label: "Groupe", icon: Users,    desc: "non définie"         },
        { id: "groups", label: "Exclusions", icon: ListFilter, desc: "Groupes · tags · providers"  },
      ],
    },
    {
      label: "Résultat",
      tabs: [
        { id: "preview", label: "Aperçu", icon: Eye,      desc: "Nom généré"          },
      ],
    },
  ];

  let activeSection = $state<SectionId>(navMemory.renaming as SectionId);
  $effect(() => { navMemory.renaming = activeSection; });

  // ── Recherche : navigation + surlignage ────────────────────────────────────
  let contentEl = $state<HTMLDivElement | null>(null);

  async function goToEntry(e: RenamingEntry) {
    activeSection = e.tab;
    await tick();
    highlight(() => contentEl, e.anchor ?? e.label);
  }

  // ── État dérivé du store ───────────────────────────────────────────────────

  let tagOrder = $derived(encoder.tagOrder);
  let disabledTags = $derived(encoder.disabledTags);
  let resCase = $derived(encoder.resolutionCase);
  let titleCase = $derived(encoder.titleCase);
  let codecFmt = $derived(encoder.codecFormat);
  let sourceCase = $derived(encoder.sourceCase);
  let yearFormat = $derived(encoder.yearFormat);
  let webSourceFmt = $derived(encoder.webSourceFormat);
  let tagSep = $derived(encoder.tagSeparator);
  let provCase = $derived(encoder.providerCase);
  let seFormat = $derived(encoder.seasonEpisodeFormat);
  let epFormat = $derived(encoder.episodeFormat);
  let team = $derived(encoder.team);
  let japVer = $derived(encoder.keepJapaneseVer);
  let useTemplate = $derived(encoder.useTemplate);

  let activeTagCount = $derived(tagOrder.length - disabledTags.size);

  // ── Aperçu partagé ────────────────────────────────────────────────────────

  function previewName(mode: "series" | "movie" = "series") {
    if (mode === "movie") {
      return encoder.getDisplayName({
        cleaned: {
          title: "Inception",
          year: "2010",
          season_episode: "",
          resolution: "1080P",
          source: "BluRay",
          provider: "AMZN",
          audio_tags: "VOSTFR",
          suggested: "",
          edition: "",
          hdr: "",
        },
        output_name: "VOSTFR AAC",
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
    }
    return encoder.getDisplayName({
      cleaned: {
        title: "Jujutsu Kaisen",
        year: "",
        season_episode: "S03E01",
        resolution: "1080P",
        source: "BluRay",
        provider: "NF",
        audio_tags: "VOSTFR",
        suggested: "",
        edition: "",
        hdr: "",
      },
      output_name: "VOSTFR AAC",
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
  }

  let previewSeries = $derived(previewName("series"));
  let previewMovie = $derived(previewName("movie"));
</script>

<div
  class="page-root"
  class:page-root--horizontal={encoder.innerNavLayout === "horizontal"}
>
  <!-- ── Sidebar ──────────────────────────────────────────────────────────── -->
  <aside class="sidebar" class:sidebar--collapsed={sidebarCollapsed(encoder.innerNavLayout)}>
    <div class="sidebar-header">
      <span class="sidebar-title">Renommage</span>
      <span class="sidebar-sub">Tags &amp; format</span>
      <SidebarToggle />
    </div>

    <nav class="sidebar-nav" aria-label="Sections">
      {#each GROUPS as group, gi}
        {#if gi > 0}
          <div class="nav-sep" aria-hidden="true"></div>
        {/if}
        <div class="nav-group-label">{group.label}</div>
        {#each group.tabs as sec}
          <button
            type="button"
            class="nav-item {activeSection === sec.id ? 'nav-item--active' : ''}"
            onclick={() => (activeSection = sec.id)}
            aria-label={sec.label}
            title={sidebarCollapsed(encoder.innerNavLayout) ? sec.label : undefined}
            aria-current={activeSection === sec.id ? "page" : undefined}
          >
            <div class="nav-item-icon">
              <sec.icon class="w-3.5 h-3.5" />
            </div>
            <div class="nav-item-text">
              <span class="nav-item-label">{sec.label}</span>
              <span class="nav-item-desc">{sec.id === "team" ? team || "non définie" : sec.id === "tags" && useTemplate ? "Ignoré (mode template)" : sec.id === "template" ? (useTemplate ? "Actif" : "Désactivé") : sec.desc}</span>
            </div>
            {#if activeSection === sec.id}
              <div class="nav-item-indicator" aria-hidden="true"></div>
            {/if}
          </button>
        {/each}
      {/each}
    </nav>

    <!-- Preview live en sidebar -->
    <div class="sidebar-preview">
      <div class="sp-label">APERÇU</div>
      <div class="sp-name">{previewSeries}</div>
      <div class="sp-meta">
        {#if useTemplate}
          Mode template
        {:else}
          {activeTagCount} tag{activeTagCount > 1 ? "s" : ""} actif{activeTagCount >
          1
            ? "s"
            : ""}
        {/if}
      </div>
    </div>
  </aside>

  <!-- ── Content panel ────────────────────────────────────────────────────── -->
  <div class="content-panel">
    <SettingsSearch
      search={(q) => searchRenaming(q)}
      onSelect={goToEntry}
      ariaLabel="Rechercher dans les réglages de renommage"
    />
    <div class="content-scroll" bind:this={contentEl}>
    {#if activeSection === "tags"}
      <TagsTab {tagOrder} {disabledTags} {yearFormat} />
    {:else if activeSection === "langtags"}
      <LangTagsTab />
    {:else if activeSection === "template"}
      <TemplateEditor />
    {:else if activeSection === "format"}
      <FormatTab
        {previewSeries}
        {previewMovie}
        {resCase}
        {titleCase}
        {codecFmt}
        {sourceCase}
        {yearFormat}
        {webSourceFmt}
        {tagSep}
        {provCase}
        {seFormat}
        {epFormat}
        {japVer}
      />
    {:else if activeSection === "team"}
      <TeamTab {team} {previewSeries} />
    {:else if activeSection === "groups"}
      <GroupsTab />
    {:else if activeSection === "preview"}
      <PreviewTab
        {previewSeries}
        {previewMovie}
        {tagOrder}
        {disabledTags}
        {team}
        {resCase}
        {titleCase}
        {seFormat}
        {epFormat}
        {japVer}
        {codecFmt}
        {sourceCase}
        {webSourceFmt}
        {tagSep}
        {provCase}
        {yearFormat}
      />
    {/if}
    </div>
  </div>
</div>

<style>
  /* ── Layout ─────────────────────────────────────────────────────────────── */
  .page-root {
    display: flex;
    height: 100%;
    overflow: hidden;
    background: var(--color-surface);
  }

  /* ── Sidebar ────────────────────────────────────────────────────────────── */
  .sidebar {
    width: 200px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    background: var(--color-panel);
    border-right: 1px solid var(--color-border);
    overflow: hidden;
  }

  .sidebar-header {
    padding: 20px 16px 14px;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }
  .sidebar-title {
    display: block;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-md);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
  }
  .sidebar-sub {
    display: block;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    margin-top: 2px;
  }

  .sidebar-nav {
    flex: 1;
    display: flex;
    flex-direction: column;
    padding: 8px 0;
    gap: 1px;
    overflow-y: auto;
  }

  /* ── Nav items ───────────────────────────────────────────────────────────── */
  .nav-item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    min-height: 48px;
    width: 100%;
    background: transparent;
    border: none;
    border-left: 2px solid transparent;
    cursor: pointer;
    text-align: left;
    transition: background calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  .nav-item:hover {
    background: color-mix(in srgb, var(--color-accent) 6%, transparent);
  }
  .nav-item--active {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    border-left-color: var(--color-accent);
  }

  .nav-item-icon {
    color: var(--color-subtext);
    flex-shrink: 0;
    display: flex;
    align-items: center;
  }
  .nav-item--active .nav-item-icon {
    color: var(--color-accent);
  }

  .nav-item-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .nav-item-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-subtext);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nav-item--active .nav-item-label {
    color: var(--color-text);
  }
  .nav-item-desc {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .nav-item-indicator {
    position: absolute;
    right: 0;
    top: 50%;
    transform: translateY(-50%);
    width: 3px;
    height: 16px;
    border-radius: 2px 0 0 2px;
    background: var(--color-accent);
  }

  /* ── Sidebar preview ─────────────────────────────────────────────────────── */
  .sidebar-preview {
    padding: 12px 14px;
    border-top: 1px solid var(--color-border);
    flex-shrink: 0;
  }
  .sp-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    margin-bottom: 5px;
  }
  .sp-name {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-text);
    line-height: 1.5;
    word-break: break-all;
    margin-bottom: 4px;
  }
  .sp-meta {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
  }

  .nav-sep {
    height: 1px;
    background: var(--color-border);
    margin: 6px 14px;
    opacity: 0.6;
  }
  .nav-group-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-subtext2);
    padding: 8px 14px 3px;
  }

  /* ── Content panel ───────────────────────────────────────────────────────── */
  .content-panel {
    flex: 1 1 0;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .content-scroll {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
  }

  /* ── Layout horizontal ──────────────────────────────────────────────────── */
  .page-root--horizontal {
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .page-root--horizontal .sidebar {
    width: 100%;
    height: auto;
    flex-direction: row;
    align-items: center;
    border-right: none;
    border-bottom: 1px solid var(--color-border);
    padding: 0 12px;
    gap: 0;
    overflow-x: auto;
    overflow-y: visible;
    flex-shrink: 0;
  }
  .page-root--horizontal .sidebar-header,
  .page-root--horizontal .sidebar-preview {
    display: none;
  }
  .page-root--horizontal .sidebar-nav {
    flex-direction: row;
    padding: 0;
    gap: 2px;
    overflow: visible;
    flex: 1;
    justify-content: center;
  }
  .page-root--horizontal .nav-item {
    flex-direction: row;
    min-height: 36px;
    width: auto;
    padding: 6px 12px;
    gap: 6px;
    border-left: none;
    border-bottom: none;
    border-radius: var(--radius-sm);
    white-space: nowrap;
  }
  .page-root--horizontal .nav-item--active {
    border-left-color: transparent;
  }
  .page-root--horizontal .nav-item-indicator {
    display: none;
  }
  .page-root--horizontal .nav-item-text {
    flex-direction: row;
    align-items: center;
    gap: 6px;
  }
  .page-root--horizontal .nav-item-desc {
    display: none;
  }
  .page-root--horizontal .content-panel {
    flex: 1 1 0;
    min-height: 0;
    min-width: 0;
  }
  .page-root--horizontal .content-scroll > :global(*) {
    max-width: 760px;
    margin-left: auto;
    margin-right: auto;
    width: 100%;
  }
</style>