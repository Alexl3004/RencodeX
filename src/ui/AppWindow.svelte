<!--
  AppWindow.svelte — fenêtre d'outil (une fenêtre = une section, voir windowsModel.ts) au-dessus de l'Accueil.

  Wrapper de <Modal modeless> : déplaçable, redimensionnable, sans voile ni capture de clic ; l'Accueil
  (table, inspecteur, progression) reste utilisable derrière. Une seule fenêtre à la fois : en ouvrir une
  seconde remplace la première (garde de fermeture consultée par le store).

  Contenu : `WINDOWS_CONTENT[id]` désigne le wrapper de la fenêtre (un composant par WindowId, `src/ui/windows/`) ;
  `COMPONENTS` (ici) résout clé → composant. Chaque wrapper affiche UNE section : plus de barre latérale, plus de
  pont `navMemory` (les anciennes pages à onglets n'existent plus).

  Clés de montage :
    - `id`  : la fenêtre est recréée (taille, focus, titre) quand on ouvre un autre id ;
    - `seq` : seul le CONTENU est remonté (autre sous-onglet Discord), sans déplacer la fenêtre.

  Taille : 100 % CSS, aucune mesure. Une fenêtre d'outil a la largeur de `WINDOW_META` et la hauteur de son contenu,
  plafonnée à l'écran (classe `win-auto`, voir le style en bas) : le défilement n'apparaît que si le contenu dépasse
  l'écran. Placement : centrée, juste sous la barre de titre (CSS) ; Logs fait exception : ancrée au bouton « Logs » de la
  barre d'état, elle s'ouvre juste au-dessus de lui (`initialPosition`). Les onglets internes sont empilés (TabView) : la
  hauteur ne saute pas au changement d'onglet. Un redimensionnement manuel devient un override par WindowId
  (`windowSizes`) qui remplace la hauteur auto ; « Réinitialiser la taille » le supprime.

  Ancres (lot 3) : `windows.pendingAnchor` est consommée ici, une fois le contenu (re)monté ou si la fenêtre
  était déjà affichée : scroll + surlignage de l'ancre, ou haut de la fenêtre si elle est absente.
-->
<script lang="ts">
  import { tick, type Component } from "svelte";
  import { RotateCcw, SlidersHorizontal, Tags, ChartColumnDecreasing, Settings as SettingsIcon, Terminal, Info, File as FileIcon } from "@lucide/svelte";
  import { Modal, Button } from "#components/base";
  import { windowSizes } from "#lib/stores/app/windowSizes.svelte";
  import { clampOverride, type Size } from "#lib/ui/windowSizing";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { WINDOWS_CONTENT, WINDOW_META, menuOf, splitCrumb, type MenuId, type WindowContentKey, type WindowId } from "#lib/stores/app/windowsModel";
  import { menuRequest } from "#lib/stores/app/menuRequest.svelte";
  import { goToAnchor } from "#lib/searchHighlight";
  import EncodingPresetsWindow from "#components/windows/EncodingPresetsWindow.svelte";
  import EncodingAudioWindow from "#components/windows/EncodingAudioWindow.svelte";
  import EncodingVerifyWindow from "#components/windows/EncodingVerifyWindow.svelte";
  import RenamingTemplateWindow from "#components/windows/RenamingTemplateWindow.svelte";
  import RenamingLangtagsWindow from "#components/windows/RenamingLangtagsWindow.svelte";
  import RenamingFormatTeamWindow from "#components/windows/RenamingFormatTeamWindow.svelte";
  import EncodingPresetEditorWindow from "#components/windows/EncodingPresetEditorWindow.svelte";
  import EncodingAutoAssignWindow from "#components/windows/EncodingAutoAssignWindow.svelte";
  import RenamingExclusionsWindow from "#components/windows/RenamingExclusionsWindow.svelte";
  import RenamingPreviewWindow from "#components/windows/RenamingPreviewWindow.svelte";
  import StatsEncodingWindow from "#components/windows/StatsEncodingWindow.svelte";
  import StatsExtractionWindow from "#components/windows/StatsExtractionWindow.svelte";
  import StatsHistoryWindow from "#components/windows/StatsHistoryWindow.svelte";
  import StatsFilesWindow from "#components/windows/StatsFilesWindow.svelte";
  import SettingsAppearanceWindow from "#components/windows/SettingsAppearanceWindow.svelte";
  import SettingsNotificationsWindow from "#components/windows/SettingsNotificationsWindow.svelte";
  import SettingsFfmpegWindow from "#components/windows/SettingsFfmpegWindow.svelte";
  import SettingsPathsWindow from "#components/windows/SettingsPathsWindow.svelte";
  import SettingsLibraryWindow from "#components/windows/SettingsLibraryWindow.svelte";
  import SettingsDetectionWindow from "#components/windows/SettingsDetectionWindow.svelte";
  import SettingsOpenSubtitlesWindow from "#components/windows/SettingsOpenSubtitlesWindow.svelte";
  import SettingsShortcutsWindow from "#components/windows/SettingsShortcutsWindow.svelte";
  import SettingsDiscordWindow from "#components/windows/SettingsDiscordWindow.svelte";
  import SettingsBackupsWindow from "#components/windows/SettingsBackupsWindow.svelte";
  import HelpAboutWindow from "#components/windows/HelpAboutWindow.svelte";
  import HelpChangelogWindow from "#components/windows/HelpChangelogWindow.svelte";
  import LogConsole from "#components/Log/LogConsole.svelte";

  /** Composant de chaque clé de `WINDOWS_CONTENT` (« tour » : recouvrement, jamais monté ici). */
  const COMPONENTS: Record<Exclude<WindowContentKey, "tour">, Component<any>> = {
    EncodingPresetsWindow, EncodingPresetEditorWindow, EncodingAutoAssignWindow, EncodingAudioWindow, EncodingVerifyWindow,
    RenamingTemplateWindow, RenamingLangtagsWindow, RenamingFormatTeamWindow, RenamingExclusionsWindow, RenamingPreviewWindow,
    StatsEncodingWindow, StatsExtractionWindow, StatsHistoryWindow, StatsFilesWindow,
    SettingsAppearanceWindow, SettingsNotificationsWindow, SettingsFfmpegWindow, SettingsPathsWindow, SettingsLibraryWindow,
    SettingsDetectionWindow, SettingsOpenSubtitlesWindow, SettingsShortcutsWindow, SettingsDiscordWindow, SettingsBackupsWindow,
    HelpAboutWindow, HelpChangelogWindow, LogConsole,
  };

  /** Icône par menu d'origine de la section ; Logs n'a pas de menu. */
  const MENU_ICONS: Record<MenuId, Component<any>> = {
    file: FileIcon,
    encoding: SlidersHorizontal,
    renaming: Tags,
    stats: ChartColumnDecreasing,
    settings: SettingsIcon,
    help: Info,
  };
  /** Fil d'Ariane cliquable : « Paramètres › Détection » → « Paramètres » rouvre le menu qui porte la fenêtre (Logs : pas de menu, titre simple). */
  const crumbFor = (id: WindowId) => {
    const m = menuOf(id);
    const parts = splitCrumb(WINDOW_META[id].title);
    return m && parts ? { ...parts, label: `Ouvrir le menu ${m.label}`, onclick: () => menuRequest.ask(m.id) } : undefined;
  };
  const iconFor = (id: WindowId): Component<any> => { const m = menuOf(id); return m ? MENU_ICONS[m.id] : Terminal; };

  const GAP = 8; // marge sous la barre de titre et sous la fenêtre

  /** Fenêtres dont la taille reste celle de `WINDOW_META` (la console Logs a sa propre mise en page pleine hauteur). */
  const FIXED_SIZE: ReadonlySet<WindowId> = new Set<WindowId>(["logs"]);

  const cssPx = (name: string, fallback: number) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || fallback;
  const titlebar = () => cssPx("--titlebar-h", 40);
  /** Zone utile des fenêtres : entre la barre du haut et la barre d'état (`--statusbar-h`). */
  const usableHeight = () => window.innerHeight - cssPx("--statusbar-h", 40);

  /**
   * Placement de Logs, calculé ici (pas par <Modal>) pour ne dépendre d'aucune mesure du DOM de la fenêtre : ancrée au bouton
   * « Logs » de la barre d'état, bord gauche aligné sur le sien, bord bas à GAP px au-dessus de lui (panneau qui sort de la
   * barre). La hauteur est plafonnée à la place disponible entre la barre de titre et le bouton : la fenêtre ne dépasse
   * donc jamais l'écran. Bouton introuvable (barre masquée) : centrée, juste sous la barre de titre.
   */
  function logsPlacement(width: number, wantedHeight: number) {
    const top = titlebar() + GAP;
    const btn = document.querySelector<HTMLElement>('[data-tour="logs"]');
    if (!btn) {
      return {
        pos: { x: Math.max(12, Math.round((window.innerWidth - width) / 2)), y: top },
        height: Math.max(0, Math.min(wantedHeight, usableHeight() - top - GAP)),
      };
    }
    const r = btn.getBoundingClientRect();
    const height = Math.max(0, Math.min(wantedHeight, r.top - GAP - top));
    return {
      pos: { x: Math.max(12, Math.min(Math.round(r.left), window.innerWidth - width - 12)), y: Math.round(r.top - GAP - height) },
      height,
    };
  }

  const cur = $derived(windows.current);

  let hostEl = $state<HTMLElement | null>(null);
  /** Vrai pendant un redimensionnement à la main : le plafond CSS est levé (c'est `draggable` qui borne). */
  let resizing = $state(false);

  /** Taille manuelle mémorisée, recadrée dans l'écran courant (autre écran, zoom) ; `null` = taille auto. */
  function overrideFor(id: WindowId): Size | null {
    if (!windowSizes.has(id)) return null; // réactif
    const o = windowSizes.store.get(id);
    if (!o) return null;
    const meta = WINDOW_META[id];
    const vp = { width: window.innerWidth, height: usableHeight() };
    return clampOverride(o, vp, { minWidth: meta.minWidth, minHeight: meta.minHeight }, titlebar() + GAP);
  }

  function onResized(id: WindowId, size: Size) { windowSizes.set(id, size); resizing = false; }
  function resetSize(id: WindowId) {
    windowSizes.clear(id);
    // `draggable` a posé width/height en ligne : on les retire, le CSS (largeur meta, hauteur du contenu) reprend la main.
    const modal = hostEl?.closest<HTMLElement>(".modal");
    if (modal) { modal.style.width = ""; modal.style.height = ""; }
    resizing = false;
  }

  // Une demande d'ancre en attente est appliquée dès que la fenêtre cible et son contenu sont montés.
  $effect(() => {
    const p = windows.pendingAnchor;
    void windows.seq; // un remontage du contenu relance l'application
    const host = hostEl;
    if (!p || !host || windows.current?.id !== p.id) return;
    let cancelled = false;
    void tick().then(() => {
      if (cancelled) return;
      windows.consumeAnchor(p.nonce);
      goToAnchor(host, p.anchor);
    });
    return () => { cancelled = true; };
  });
</script>

{#if cur}
  {@const id = cur.id}
  {@const meta = WINDOW_META[id]}
  {@const key = WINDOWS_CONTENT[id]}
  {@const Content = key === "tour" ? null : COMPONENTS[key]}
  {@const fixed = FIXED_SIZE.has(id)}
  {@const ov = overrideFor(id)}
  {@const width = ov?.width ?? Math.min(meta.width, window.innerWidth - 24)}
  {@const placement = fixed ? logsPlacement(width, ov?.height ?? meta.height) : null}
  {@const fixedHeight = placement ? placement.height : ov?.height}
  {#key id}
    <Modal
      modeless
      flush
      class={fixed ? "win-logs" : ov || resizing ? "win-tool" : "win-tool win-auto"}
      title={meta.title}
      crumb={crumbFor(id)}
      icon={iconFor(id)}
      {width}
      height={fixedHeight}
      closeOnOutside={!fixed && key !== "tour"}
      resizable={{ minWidth: meta.minWidth, minHeight: meta.minHeight }}
      position={placement?.pos}
      onresizestart={() => (resizing = true)}
      onresized={(size) => onResized(id, size)}
      onclose={() => void windows.requestClose(id)}
    >
      {#snippet headerActions()}
        {#if windowSizes.has(id)}
          <Button variant="ghost" size="sm" title="Réinitialiser la taille" aria-label="Réinitialiser la taille" onclick={() => resetSize(id)}>
            <RotateCcw class="w-3.5 h-3.5" />
          </Button>
        {/if}
      {/snippet}
      <div class="window-host" class:window-host--auto={!fixed} role="region" aria-label={meta.title} data-app-window={id} data-surface="window" bind:this={hostEl}>
        {#key windows.seq}
          {#if Content}
            <Content />
          {/if}
        {/key}
      </div>
    </Modal>
  {/key}
{/if}

<style>
  /* Logs : mise en page pleine hauteur d'origine. */
  .window-host {
    flex: 1 1 0;
    min-height: 0;
    display: flex;
  }
  .window-host > :global(*) {
    flex: 1 1 0;
    min-width: 0;
  }
  /* Fenêtres d'outils : colonne flex qui peut rétrécir à chaque niveau (min-height: 0) → la hauteur est celle du contenu,
     puis le seul défilement est `.win-scroll` quand le plafond de la fenêtre est atteint. */
  .window-host--auto {
    flex: 1 1 auto;
    flex-direction: column;
    overflow: hidden;
  }
  .window-host--auto > :global(*) {
    flex: 1 1 auto;
    min-height: 0;
  }

  /* Placement : centrée horizontalement, juste sous la barre de titre. Pas de JS : suit le zoom et les changements d'écran. */
  :global(.modal.modal--modeless.win-tool.modal--centered) {
    top: calc(var(--titlebar-h, 40px) + 8px);
    translate: -50% 0;
  }
  /* Logs : posée sur la barre d'état → ombre portée vers le haut (celle des fenêtres, très diffuse vers le bas, déborderait sur la barre). */
  :global(.modal.win-logs) { box-shadow: var(--sh-dock); }
  /* Hauteur auto : celle du contenu, plafonnée à l'écran. `!important` : `draggable` pose `max-height: none` en ligne ;
     la classe est retirée pendant et après un redimensionnement manuel (l'override prend alors le relais). */
  :global(.modal.win-auto) {
    height: auto;
    max-height: calc(100dvh - var(--titlebar-h, 40px) - var(--statusbar-h, 40px) - 16px) !important;
    max-width: calc(100vw - 24px) !important;
  }
</style>
