<!--
  AppRail — rail d'icônes à gauche (direction « Studio », --rail-w) : les espaces de travail (#lib/stores/app/spacesModel).
  Une icône ouvre la première section de son espace (SpaceView, en place) ; File d'attente revient à l'Accueil.
    Haut : File d'attente (compteur des fichiers prêts), Préréglages, Nommage, Statistiques.
    Bas : Logs (console flottante, ouverte par-dessus l'espace affiché ; un second clic la ferme), Aide (point si une mise à jour est disponible), Paramètres.
  L'icône dont la section est affichée porte un liseré d'accent et `aria-current="page"`. Fond Mica (--chrome-bg),
  comme la barre de titre.
-->
<script lang="ts">
  import type { Component } from "svelte";
  import { ListVideo, SlidersHorizontal, Tags, ChartColumnDecreasing, Terminal, Settings, CircleHelp } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { windows } from "#lib/stores/app/windows.svelte";
  import type { WindowId } from "#lib/stores/app/windowsModel";
  import { spaceOf, type SpaceId } from "#lib/stores/app/spacesModel";
  import { spaceMemory } from "#lib/stores/app/spaceMemory.svelte";
  import { about } from "#lib/stores/app/about.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";

  type RailItem = {
    id: string;
    label: string;
    icon: Component<any>;
    /** Fenêtre ouverte au clic (`null` = Accueil). */
    window: WindowId | null;
    /** Espace dont les sections allument l'icône. */
    space?: SpaceId;
  };

  const TOP: RailItem[] = [
    { id: "queue", label: "File d'attente", icon: ListVideo, window: null },
    { id: "presets", label: "Préréglages", icon: SlidersHorizontal, window: "encoding-presets", space: "presets" },
    { id: "naming", label: "Nommage", icon: Tags, window: "renaming-template", space: "naming" },
    { id: "stats", label: "Statistiques", icon: ChartColumnDecreasing, window: "stats-encoding", space: "stats" },
  ];
  const BOTTOM: RailItem[] = [
    { id: "logs", label: "Logs", icon: Terminal, window: "logs" },
    { id: "help", label: "Aide", icon: CircleHelp, window: "help-about", space: "help" },
    { id: "settings", label: "Paramètres", icon: Settings, window: "settings-home", space: "settings" },
  ];

  const readyCount = $derived(encoder.files.filter((f) => f.status === "ready").length);

  const updateAvailable = $derived(about.status === "available");

  function isActive(it: RailItem): boolean {
    const cur = windows.current?.id ?? null;
    const sp = spaceOf(cur);
    if (it.window === "logs") return windows.logsOpen;
    if (it.window === null) return sp === null; // Accueil visible (rien d'ouvert, ou Logs qui flotte par-dessus)
    if (it.space) return sp?.id === it.space;
    return cur === it.window;
  }

  function go(it: RailItem) {
    if (it.window === null) { void windows.closeAllWindows(); return; }
    // Logs : console flottante, ouverte ou fermée sans quitter l'espace affiché.
    if (it.window === "logs") { void (windows.logsOpen ? windows.requestClose("logs") : windows.open({ id: "logs" })); return; }
    // Espace déjà affiché : on reste sur sa section courante.
    if (it.space && spaceOf(windows.current?.id)?.id === it.space) return;
    // Un espace rouvre sa dernière section (Statistiques › Historique par fichier…), sinon la première.
    void windows.open({ id: it.space ? spaceMemory.sectionFor(it.space, it.window) : it.window });
  }
</script>

{#snippet railButton(it: RailItem)}
  {@const Icon = it.icon}
  {@const active = isActive(it)}
  <Button
    variant="ghost"
    class="rail-btn {active ? 'rail-btn--on' : ''}"
    aria-label={it.label}
    aria-current={active ? "page" : undefined}
    data-tour="rail-{it.id}"
    title={it.id === "help" && updateAvailable ? `${it.label} — mise à jour disponible` : it.label}
    onclick={() => go(it)}
  >
    <Icon class="rail-ico" aria-hidden="true" />
    {#if it.id === "queue" && readyCount > 0}<span class="rail-count" aria-hidden="true">{readyCount > 99 ? "99+" : readyCount}</span>{/if}
    {#if it.id === "help" && updateAvailable}<span class="rail-dot" title="Mise à jour disponible"></span>{/if}
  </Button>
{/snippet}

<nav class="rail" aria-label="Espaces de travail">
  {#each TOP as it (it.id)}{@render railButton(it)}{/each}
  <span class="rail-spacer"></span>
  {#each BOTTOM as it (it.id)}{@render railButton(it)}{/each}
</nav>

<style>
  .rail {
    flex: none;
    width: var(--rail-w);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-2);
    padding: var(--sp-4) 0;
    background: var(--chrome-bg);
    user-select: none;
  }
  .rail-spacer { flex: 1; }
  .rail :global(.btn.rail-btn) {
    position: relative;
    width: 36px;
    height: 36px;
    min-height: 0;
    padding: 0;
    border: 0;
    color: var(--color-subtext);
  }
  .rail :global(.btn.rail-btn:hover) { color: var(--color-text); }
  .rail :global(.btn.rail-btn--on) { color: var(--color-text); background-color: var(--hover-veil); }
  /* Liseré d'accent à gauche de l'icône active (même grammaire que la sélection de ligne). */
  .rail :global(.btn.rail-btn--on::before) {
    content: "";
    position: absolute;
    left: calc(var(--sp-3) * -1);
    top: 10px;
    bottom: 10px;
    width: 3px;
    border-radius: 2px;
    background: var(--color-accent);
  }
  .rail :global(.rail-ico) { width: 20px; height: 20px; }
  .rail-dot { position: absolute; top: 6px; right: 6px; width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); }
  .rail-count {
    position: absolute;
    top: 2px;
    right: 1px;
    min-width: 16px;
    height: 16px;
    padding: 0 var(--sp-1);
    box-sizing: border-box;
    border-radius: var(--radius-full);
    background: var(--color-track);
    font-size: var(--fs-2xs);
    font-weight: 600;
    line-height: 16px;
    text-align: center;
    color: var(--color-text);
    font-variant-numeric: tabular-nums;
  }
</style>
