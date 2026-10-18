<script lang="ts">
  import { navMemory } from "$lib/stores/app/nav.svelte";
  import { Languages, Headphones, MessageSquare } from "@lucide/svelte";

  import LanguagesTab     from "./LanguagesTab.svelte";
  import DefaultAudioTab  from "./DefaultAudioTab.svelte";
  import DefaultSubsTab   from "./DefaultSubsTab.svelte";

  type SubId = "languages" | "defaultAudio" | "defaultSubs";

  const SUBTABS: { id: SubId; label: string; icon: any }[] = [
    { id: "languages",    label: "Langues conservées",       icon: Languages     },
    { id: "defaultAudio", label: "Audio par défaut",         icon: Headphones    },
    { id: "defaultSubs",  label: "Sous-titres par défaut",   icon: MessageSquare },
  ];

  // Le sous-onglet vit dans navMemory : mémorisé entre deux lancements, et
  // modifiable depuis la recherche d'EncodingSettings.
  let active = $derived(navMemory.encodingTracks as SubId);
</script>

<div class="shell">
  <nav class="subnav" aria-label="Sections des pistes">
    {#each SUBTABS as sub}
      <button
        type="button"
        class="subtab {active === sub.id ? 'subtab--active' : ''}"
        onclick={() => (navMemory.encodingTracks = sub.id)}
        aria-current={active === sub.id ? "page" : undefined}
      >
        <sub.icon class="w-3 h-3" />
        {sub.label}
      </button>
    {/each}
  </nav>

  <div class="sub-content">
    {#if active === "languages"}
      <LanguagesTab />
    {:else if active === "defaultAudio"}
      <DefaultAudioTab />
    {:else if active === "defaultSubs"}
      <DefaultSubsTab />
    {/if}
  </div>
</div>

<style>
  .shell { display: flex; flex-direction: column; min-height: 100%; }

  .subnav {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 12px 32px 0;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
    overflow-x: auto;
    flex-shrink: 0;
  }

  /* Sous-onglets répartis sur toute la largeur, libellés centrés. */
  .subtab {
    flex: 1 1 0;
    min-width: max-content;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 6px 14px;
    border: none;
    border-bottom: 2px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    font-size: var(--fs-xs);
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    margin-bottom: -1px;
    transition: color calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  .subtab:hover { color: var(--color-text); }
  .subtab--active { color: var(--color-accent); border-bottom-color: var(--color-accent); }
  .subtab:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }

  .sub-content { flex: 1 1 auto; min-width: 0; }
</style>
