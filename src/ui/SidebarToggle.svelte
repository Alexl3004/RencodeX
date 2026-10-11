<!--
  SidebarToggle.svelte — bouton réduire / déplier les barres latérales internes.
  À placer en dernier enfant de `.sidebar-header` (positionné en absolu dans l'en-tête).
  Invisible en navigation interne horizontale (la barre n'est alors plus latérale).
-->
<script lang="ts">
  import { PanelLeftClose, PanelLeftOpen } from "@lucide/svelte";
  import { sidebar } from "$lib/stores/app/sidebar.svelte";
  import { withShortcut } from "$lib/stores/prefs/shortcuts.store.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
</script>

{#if encoder.innerNavLayout === "vertical"}
  <button
    type="button"
    class="sb-toggle"
    onclick={() => sidebar.toggle()}
    title={withShortcut(sidebar.collapsed ? "Déplier le menu" : "Réduire le menu (icônes seules)", "toggle-sidebar")}
    aria-label={sidebar.collapsed ? "Déplier le menu latéral" : "Réduire le menu latéral"}
    aria-pressed={sidebar.collapsed}
  >
    {#if sidebar.collapsed}
      <PanelLeftOpen size={14} aria-hidden="true" />
    {:else}
      <PanelLeftClose size={14} aria-hidden="true" />
    {/if}
  </button>
{/if}

<style>
  .sb-toggle {
    position: absolute;
    top: 50%;
    right: 8px;
    transform: translateY(-50%);
    display: flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: none;
    border-radius: var(--radius-xs);
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .sb-toggle:hover {
    background: var(--color-muted);
    color: var(--color-text);
  }
  /* Réduit : le bouton se centre dans l'en-tête de 52 px. */
  :global(.sidebar--collapsed) .sb-toggle {
    right: auto;
    left: 50%;
    transform: translate(-50%, -50%);
  }
</style>