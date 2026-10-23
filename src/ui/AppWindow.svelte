<!--
  AppWindow.svelte — fenêtre d'outil (une fenêtre = une section, voir windowsModel.ts) au-dessus de l'Accueil.

  Wrapper de <Modal modeless> : déplaçable, redimensionnable, sans voile ni capture de clic ; l'Accueil
  (table, inspecteur, progression) reste utilisable derrière. Une seule fenêtre à la fois : en ouvrir une
  seconde est refusée par le store tant que la première n'est pas fermée.

  Contenu : `WINDOWS_CONTENT[id]` désigne le wrapper de la fenêtre (un composant par WindowId, `src/ui/windows/`) ;
  `COMPONENTS` (ici) résout clé → composant. Chaque wrapper affiche UNE section : plus de barre latérale, plus de
  pont `navMemory` (les anciennes pages à onglets n'existent plus).

  Clés de montage :
    - `id`  : la fenêtre est recréée (taille, focus, titre) quand on ouvre un autre id ;
    - `seq` : seul le CONTENU est remonté (autre sous-onglet Discord), sans déplacer la fenêtre.

  Taille (auto-size) : la fenêtre est MESURÉE avant d'être affichée (`win-pending` = visibility:hidden), puis affichée
  directement à sa taille finale (voir `lib/ui/autoSizer.ts` pour l'ordre mesure → apply → reveal, et
  `lib/ui/windowSizing.ts` pour les bornes). Un redimensionnement manuel devient un override par WindowId
  (`windowSizes`) qui gagne sur l'auto-size ; « Réinitialiser la taille » le supprime.

  Ancres (lot 3) : `windows.pendingAnchor` est consommée ici, une fois le contenu (re)monté ou si la fenêtre
  était déjà affichée : scroll + surlignage de l'ancre, ou haut de la fenêtre si elle est absente.
-->
<script lang="ts">
  import { tick, type Component } from "svelte";
  import { RotateCcw, SlidersHorizontal, Tags, ChartColumnDecreasing, Settings as SettingsIcon, Terminal, Info } from "@lucide/svelte";
  import { Modal, Button } from "$components/base";
  import { windowSizes } from "$lib/stores/app/windowSizes.svelte";
  import { createAutoSizer } from "$lib/ui/autoSizer";
  import { placeWindow, type Size } from "$lib/ui/windowSizing";
  import { windows } from "$lib/stores/app/windows.svelte";
  import { WINDOWS_CONTENT, WINDOW_META, menuOf, type MenuId, type WindowContentKey, type WindowId } from "$lib/stores/app/windowsModel";
  import { goToAnchor } from "$lib/searchHighlight";
  import { WINDOW_TABS } from "$lib/ui/windowTabs";
  import EncodingPresetsWindow from "$components/windows/EncodingPresetsWindow.svelte";
  import EncodingAudioWindow from "$components/windows/EncodingAudioWindow.svelte";
  import EncodingVerifyWindow from "$components/windows/EncodingVerifyWindow.svelte";
  import RenamingTemplateWindow from "$components/windows/RenamingTemplateWindow.svelte";
  import RenamingLangtagsWindow from "$components/windows/RenamingLangtagsWindow.svelte";
  import RenamingFormatTeamWindow from "$components/windows/RenamingFormatTeamWindow.svelte";
  import RenamingExclusionsWindow from "$components/windows/RenamingExclusionsWindow.svelte";
  import RenamingPreviewWindow from "$components/windows/RenamingPreviewWindow.svelte";
  import StatsEncodingWindow from "$components/windows/StatsEncodingWindow.svelte";
  import StatsExtractionWindow from "$components/windows/StatsExtractionWindow.svelte";
  import StatsHistoryWindow from "$components/windows/StatsHistoryWindow.svelte";
  import StatsFilesWindow from "$components/windows/StatsFilesWindow.svelte";
  import SettingsAppearanceWindow from "$components/windows/SettingsAppearanceWindow.svelte";
  import SettingsNotificationsWindow from "$components/windows/SettingsNotificationsWindow.svelte";
  import SettingsFfmpegWindow from "$components/windows/SettingsFfmpegWindow.svelte";
  import SettingsPathsWindow from "$components/windows/SettingsPathsWindow.svelte";
  import SettingsShortcutsWindow from "$components/windows/SettingsShortcutsWindow.svelte";
  import SettingsDiscordWindow from "$components/windows/SettingsDiscordWindow.svelte";
  import SettingsTransferWindow from "$components/windows/SettingsTransferWindow.svelte";
  import SettingsBackupsWindow from "$components/windows/SettingsBackupsWindow.svelte";
  import HelpAboutWindow from "$components/windows/HelpAboutWindow.svelte";
  import HelpChangelogWindow from "$components/windows/HelpChangelogWindow.svelte";
  import LogConsole from "$components/Log/LogConsole.svelte";

  /** Composant de chaque clé de `WINDOWS_CONTENT` (« tour » : recouvrement, jamais monté ici). */
  const COMPONENTS: Record<Exclude<WindowContentKey, "tour">, Component<any>> = {
    EncodingPresetsWindow, EncodingAudioWindow, EncodingVerifyWindow,
    RenamingTemplateWindow, RenamingLangtagsWindow, RenamingFormatTeamWindow, RenamingExclusionsWindow, RenamingPreviewWindow,
    StatsEncodingWindow, StatsExtractionWindow, StatsHistoryWindow, StatsFilesWindow,
    SettingsAppearanceWindow, SettingsNotificationsWindow, SettingsFfmpegWindow, SettingsPathsWindow,
    SettingsShortcutsWindow, SettingsDiscordWindow, SettingsTransferWindow, SettingsBackupsWindow,
    HelpAboutWindow, HelpChangelogWindow, LogConsole,
  };

  /** Icône par menu d'origine de la section ; Logs n'a pas de menu. */
  const MENU_ICONS: Record<MenuId, Component<any>> = {
    encoding: SlidersHorizontal,
    renaming: Tags,
    stats: ChartColumnDecreasing,
    settings: SettingsIcon,
    help: Info,
  };
  const iconFor = (id: WindowId): Component<any> => { const m = menuOf(id); return m ? MENU_ICONS[m.id] : Terminal; };

  const GAP = 8; // marge sous la barre de titre

  /** Position initiale : centrée, juste sous la barre de titre (Modal la recadre dans la fenêtre). */
  function initialPosition(width: number) {
    const bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--titlebar-h")) || 40;
    return { x: Math.max(12, Math.round((window.innerWidth - width) / 2)), y: bar + GAP };
  }

  const cur = $derived(windows.current);

  let hostEl = $state<HTMLElement | null>(null);

  // ── Auto-size : mesure avant affichage, override manuel, reset ──────────────
  /** Tant que `false`, la fenêtre est masquée (visibility:hidden) : aucune taille intermédiaire n'est jamais visible. */
  let revealed = $state(false);
  let pos = $state<{ x: number; y: number }>({ x: 12, y: 48 });
  let sizer: ReturnType<typeof createAutoSizer> | null = null;
  /** Fenêtres dont la taille reste celle de `WINDOW_META` (la console Logs a sa propre mise en page pleine hauteur). */
  const FIXED_SIZE: ReadonlySet<WindowId> = new Set<WindowId>(["logs"]);
  /** Fenêtres à onglets (Discord : Connexion / Notifications ; onglets internes de WINDOW_TABS) : la taille suit le chargement initial puis ne bouge plus au changement d'onglet. */
  const SETTLE_MS: Partial<Record<WindowId, number>> = {
    "settings-discord": 1000,
    "renaming-template": 1000, // accordéon (mode template / mode tags) : replier ou déplier ne redimensionne pas la fenêtre
    ...Object.fromEntries(Object.keys(WINDOW_TABS).map((id) => [id, 1000])),
  };
  /** Délai sans interaction avant que l'auto-size reprenne (croissance seulement). */
  const IDLE_MS = 800;

  /** Action posée sur l'hôte : crée le dimensionneur de CETTE fenêtre (une instance par `{#key id}`). */
  function autoSize(node: HTMLElement, id: WindowId) {
    const modal = node.closest<HTMLElement>(".modal");
    const meta = WINDOW_META[id];
    if (!modal || FIXED_SIZE.has(id)) { revealed = true; return; }
    const vp = () => ({ width: window.innerWidth, height: window.innerHeight });
    const top = () => (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--titlebar-h")) || 40) + GAP;
    const scroller = () => node.querySelector<HTMLElement>(".win-scroll");

    const s = createAutoSizer({
      id,
      limits: { minWidth: meta.minWidth, minHeight: meta.minHeight, maxWidth: meta.width },
      overrides: windowSizes.store,
      viewport: vp,
      beginMeasure: () => { modal.dataset.winMeasuring = ""; },
      endMeasure: () => { delete modal.dataset.winMeasuring; },
      // Contenu non contraint (voir CSS `data-win-measuring`) : la taille du cadre = taille naturelle du contenu.
      // Le défilement est conservé : basculer overflow le remettrait à zéro.
      measure: () => {
        const sc = scroller(); const y = sc?.scrollTop ?? 0;
        const size = { width: modal.offsetWidth, height: modal.offsetHeight };
        if (sc) sc.scrollTop = y;
        return size;
      },
      apply: (size: Size) => {
        modal.style.width = `${size.width}px`;
        modal.style.height = `${size.height}px`;
        pos = placeWindow(size, vp(), top());
      },
      reveal: () => { revealed = true; },
    });
    sizer = s;
    s.start(); // AVANT le premier paint : mesure → taille → affichage

    // Contenu qui change (chargement asynchrone, vue Discord) ou viewport (2ᵉ écran, zoom) : recalcul — sans effet si override.
    let raf = 0;
    const refresh = (force = false) => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => s.refresh({ force })); };
    const onViewport = () => refresh(true);
    // Interaction : figé tant que l'utilisateur agit (+ IDLE_MS), puis croissance seulement.
    let idle = 0;
    const onInteract = () => { s.freeze(); clearTimeout(idle); idle = window.setTimeout(() => s.thaw(), IDLE_MS); };
    const INTERACT = ["pointerdown", "keydown", "wheel"] as const;
    for (const t of INTERACT) modal.addEventListener(t, onInteract, { passive: true });
    const settle = SETTLE_MS[id];
    const settleTimer = settle ? window.setTimeout(() => s.stopFollowing(), settle) : 0;
    const ro = new ResizeObserver(() => refresh());
    const watch = () => { ro.disconnect(); for (const c of scroller()?.children ?? []) ro.observe(c); };
    watch();
    const mo = new MutationObserver(watch);
    const sc0 = scroller();
    if (sc0) mo.observe(sc0, { childList: true });
    window.addEventListener("resize", onViewport);
    if (import.meta.env.DEV) void import("$lib/dev/windowMetrics").then((m) => m.recordWindow(id, node, modal, vp()));

    return {
      destroy() {
        cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect();
        clearTimeout(idle); clearTimeout(settleTimer);
        for (const t of INTERACT) modal.removeEventListener(t, onInteract);
        window.removeEventListener("resize", onViewport);
        if (sizer === s) sizer = null;
      },
    };
  }

  function onResized(id: WindowId, size: Size) { sizer?.userResized(size); windowSizes.set(id, size); }
  function resetSize(id: WindowId) { windowSizes.clear(id); sizer?.reset(); }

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
  {@const width = Math.min(meta.width, window.innerWidth - 24)}
  {#key id}
    <Modal
      modeless
      flush
      class={revealed ? "" : "win-pending"}
      title={meta.title}
      icon={iconFor(id)}
      {width}
      resizable={{ minWidth: meta.minWidth, minHeight: meta.minHeight }}
      position={FIXED_SIZE.has(id) ? initialPosition(width) : pos}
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
      <div class="window-host" role="region" aria-label={meta.title} data-app-window={id} data-surface="window" bind:this={hostEl} use:autoSize={id}>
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
  /* Les pages (`height: 100%`) remplissent le corps de la fenêtre, qui a une hauteur définie. */
  .window-host {
    flex: 1 1 0;
    min-height: 0;
    display: flex;
  }
  /* Mesure (le temps d'une lecture, sans paint) : le cadre prend la taille NATURELLE de son contenu. */
  :global(.modal[data-win-measuring]) { width: max-content !important; height: auto !important; max-width: none !important; max-height: none !important; }
  :global(.modal[data-win-measuring]) .window-host { flex: 0 0 auto; }
  :global(.modal[data-win-measuring] .win) { height: auto; overflow: visible; }
  :global(.modal[data-win-measuring] .win-scroll) { flex: 0 0 auto; overflow: visible; }
  /* Pas de flash : masquée jusqu'à la première mesure (ne change ni la mise en page ni le focus). */
  :global(.modal.win-pending) { visibility: hidden; }
  .window-host > :global(*) {
    flex: 1 1 0;
    min-width: 0;
  }
</style>
