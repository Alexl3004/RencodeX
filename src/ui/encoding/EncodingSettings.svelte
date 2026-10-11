<script lang="ts">
  import { sidebarCollapsed } from "$lib/stores/app/sidebar.svelte";
  import SidebarToggle from "$components/SidebarToggle.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { navMemory } from "$lib/stores/app/nav.svelte";
  import { tick } from "svelte";
  import SettingsSearch from "$components/setting/SettingsSearch.svelte";
  import { searchEncoding, type EncodingEntry } from "$lib/stores/prefs/sectionsIndex";
  import { highlight } from "$lib/searchHighlight";
  import { Zap, Video, Volume2, Box, Subtitles, Languages, Headphones, MessageSquare } from "@lucide/svelte";

  import PresetsTab   from "./PresetsTab.svelte";
  import VideoTab     from "./VideoTab.svelte";
  import AudioTab     from "./AudioTab.svelte";
  import ContainerTab from "./ContainerTab.svelte";
  import SubtitlesTab from "./SubtitlesTab.svelte";
  import LanguagesTab from "./LanguagesTab.svelte";
  import DefaultAudioTab from "./DefaultAudioTab.svelte";
  import DefaultSubsTab  from "./DefaultSubsTab.svelte";

  let { onClose }: { onClose?: () => void } = $props();

  type SectionId =
    | "presets" | "video" | "audio" | "container"
    | "subtitles" | "languages"
    | "defaultAudio" | "defaultSubs";

  type SectionDef = { id: SectionId; label: string; icon: any; desc: string };
  type GroupDef   = { label: string; tabs: SectionDef[] };

  const GROUPS: GroupDef[] = [
    {
      label: "Profil",
      tabs: [
        { id: "presets",   label: "Préréglages", icon: Zap,       desc: "Qualité & vitesse"  },
        { id: "video",     label: "Vidéo",       icon: Video,     desc: "Encodage / copie"   },
        { id: "audio",     label: "Audio",       icon: Volume2,   desc: "Codec & débit"      },
        { id: "container", label: "Conteneur",   icon: Box,       desc: "MKV / MP4"          },
      ],
    },
    {
      label: "Pistes",
      tabs: [
        { id: "subtitles", label: "Sous-titres", icon: Subtitles, desc: "Extraction"         },
        { id: "languages", label: "Langues",     icon: Languages, desc: "Ordre de priorité"  },
      ],
    },
    {
      label: "Par défaut",
      tabs: [
        { id: "defaultAudio", label: "Audio",       icon: Headphones,    desc: "Piste lue d'office"     },
        { id: "defaultSubs",  label: "Sous-titres", icon: MessageSquare, desc: "Piste affichée d'office" },
      ],
    },
  ];

  let activeSection = $state<SectionId>(navMemory.encoding as SectionId);
  $effect(() => { navMemory.encoding = activeSection; });

  // ── Recherche : navigation + surlignage ────────────────────────────────────
  let contentEl = $state<HTMLDivElement | null>(null);

  async function goToEntry(e: EncodingEntry) {
    activeSection = e.tab;
    await tick();
    highlight(() => contentEl, e.anchor ?? e.label);
  }
</script>

<div
  class="root"
  class:root--horizontal={encoder.innerNavLayout === "horizontal"}
>
  <!-- Sidebar -->
  <aside class="sidebar" class:sidebar--collapsed={sidebarCollapsed(encoder.innerNavLayout)}>
    <div class="sidebar-header">
      <span class="sidebar-title">Encodage</span>
      <span class="sidebar-sub">
        {encoder.videoMode === "copy" ? "Copie · Remux" : "H.265 · NVENC"}
      </span>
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
              <span class="nav-item-desc">{sec.desc}</span>
            </div>
            {#if activeSection === sec.id}
              <div class="nav-item-indicator" aria-hidden="true"></div>
            {/if}
          </button>
        {/each}
      {/each}
    </nav>
  </aside>

  <!-- Contenu -->
  <div class="content-panel">
    <SettingsSearch
      search={(q) => searchEncoding(q)}
      onSelect={goToEntry}
      ariaLabel="Rechercher dans les réglages d'encodage"
    />
    <div class="content" bind:this={contentEl}>
    {#if activeSection === "presets"}
      <PresetsTab />
    {:else if activeSection === "video"}
      <VideoTab />
    {:else if activeSection === "audio"}
      <AudioTab />
    {:else if activeSection === "container"}
      <ContainerTab />
    {:else if activeSection === "subtitles"}
      <SubtitlesTab />
    {:else if activeSection === "languages"}
      <LanguagesTab />
    {:else if activeSection === "defaultAudio"}
      <DefaultAudioTab />
    {:else if activeSection === "defaultSubs"}
      <DefaultSubsTab />
    {/if}
    </div>
  </div>
</div>

<style>
  .root {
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

  /* ── Contenu ────────────────────────────────────────────────────────────── */
  .content-panel {
    flex: 1 1 0;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .content {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
  }

  /* ── Layout horizontal ──────────────────────────────────────────────────── */
  .root--horizontal {
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }
  .root--horizontal .sidebar {
    width: 100%;
    height: auto;
    flex-direction: row;
    align-items: center;
    border-right: none;
    border-bottom: 1px solid var(--color-border);
    padding: 0 10px;
    overflow-x: auto;
    overflow-y: visible;
    flex-shrink: 0;
  }
  .root--horizontal .sidebar-header { display: none; }
  .root--horizontal .sidebar-nav {
    flex-direction: row;
    padding: 0;
    gap: 2px;
    overflow: visible;
    flex: 1;
    justify-content: center;
  }
  .root--horizontal .nav-item {
    flex-direction: row;
    min-height: 36px;
    width: auto;
    padding: 6px 14px;
    gap: 6px;
    border-left: none;
    border-bottom: none;
    border-radius: var(--radius-sm);
    white-space: nowrap;
  }
  .root--horizontal .nav-item--active {
    border-left-color: transparent;
  }
  .root--horizontal .nav-item-indicator { display: none; }
  .root--horizontal .nav-item-text {
    flex-direction: row;
    align-items: center;
    gap: 6px;
  }
  .root--horizontal .nav-item-desc { display: none; }
  .root--horizontal .content {
    flex: 1 1 0;
    min-height: 0;
    min-width: 0;
    overflow-y: auto;
  }
</style>