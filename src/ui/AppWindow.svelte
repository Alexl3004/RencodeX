<!--
  AppWindow.svelte — fenêtre d'outil (une fenêtre = une section, voir windowsModel.ts) au-dessus de l'Accueil.

  Wrapper de <Modal modeless> : déplaçable, redimensionnable, sans voile ni capture de clic ; l'Accueil
  (table, inspecteur, progression) reste utilisable derrière. Une seule fenêtre à la fois : en ouvrir une
  seconde est refusée par le store tant que la première n'est pas fermée.

  Contenu : `WINDOWS_CONTENT[id]` désigne un composant par clé ; `COMPONENTS` (ici) résout clé → composant. Pour
  l'instant, ce sont les pages existantes (barre latérale encore visible).

  Pont transitoire (prompt 2/2 : à supprimer avec la barre latérale) : ces pages lisent leur onglet de départ dans
  `navMemory` à l'initialisation. Avant tout (re)montage, `SECTION_TAB[id]` (navModel.ts) y est donc écrit, ainsi que
  le sous-onglet Discord demandé : la fenêtre s'ouvre sur LA section de son id.

  Clés de montage :
    - `id`  : la fenêtre est recréée (taille, focus, titre) quand on ouvre un autre id ;
    - `seq` : seul le CONTENU est remonté (autre sous-onglet Discord), sans déplacer la fenêtre.

  Ancres (lot 3) : `windows.pendingAnchor` est consommée ici, une fois le contenu (re)monté ou si la fenêtre
  était déjà affichée : scroll + surlignage de l'ancre, ou haut de la fenêtre si elle est absente.
-->
<script lang="ts">
  import { tick, untrack, type Component } from "svelte";
  import { SlidersHorizontal, Tags, ChartColumnDecreasing, Settings as SettingsIcon, Terminal, Info } from "@lucide/svelte";
  import { Modal } from "$components/base";
  import { windows } from "$lib/stores/app/windows.svelte";
  import { navMemory } from "$lib/stores/app/nav.svelte";
  import { SECTION_TAB } from "$lib/stores/app/navModel";
  import { WINDOWS_CONTENT, WINDOW_META, menuOf, type MenuId, type WindowContentKey, type WindowId } from "$lib/stores/app/windowsModel";
  import { goToAnchor } from "$lib/searchHighlight";
  import EncodingSettings from "$components/encoding/EncodingSettings.svelte";
  import RenamingSettings from "$components/renaming/RenamingSettings.svelte";
  import Dashboard from "$components/dashboard/Dashboard.svelte";
  import Settings from "$components/setting/Settings.svelte";
  import LogConsole from "$components/Log/LogConsole.svelte";
  import AboutTab from "$components/setting/AboutTab.svelte";

  /** Composant de chaque clé de `WINDOWS_CONTENT` (« tour » : recouvrement, jamais monté ici). */
  const COMPONENTS: Record<Exclude<WindowContentKey, "tour">, Component<any>> = {
    EncodingSettings, RenamingSettings, Dashboard, Settings, LogConsole, AboutTab,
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

  // Pont transitoire (voir en-tête) : s'exécute AVANT le montage du contenu, et seulement quand le contenu change
  // (`seq`) : réouvrir la même fenêtre pour une ancre ne touche pas à l'onglet que l'utilisateur a déplacé.
  $effect.pre(() => {
    void windows.seq;
    const c = untrack(() => windows.current);
    if (!c) return;
    const t = SECTION_TAB[c.id];
    if (t) navMemory[t.key] = t.tab;
    if (c.sub) navMemory.settingsDiscord = c.sub;
  });

  let hostEl = $state<HTMLElement | null>(null);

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
      title={meta.title}
      icon={iconFor(id)}
      {width}
      height={meta.height}
      resizable={{ minWidth: meta.minWidth, minHeight: meta.minHeight }}
      position={initialPosition(width)}
      onclose={() => void windows.requestClose(id)}
    >
      <div class="window-host" role="region" aria-label={meta.title} data-app-window={id} bind:this={hostEl}>
        {#key windows.seq}
          {#if Content}
            <!-- `onClose` : seule la page Nommage le reçoit (comme avant) ; les autres n'ont pas de bouton « Fermer » interne. -->
            <Content {...(key === "RenamingSettings" ? { onClose: () => void windows.requestClose() } : {})} />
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
  .window-host > :global(*) {
    flex: 1 1 0;
    min-width: 0;
  }
</style>
