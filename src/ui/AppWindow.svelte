<!--
  AppWindow.svelte — fenêtre d'outil (Encodage, Nommage, Statistiques, Paramètres, Logs, À propos) au-dessus de l'Accueil.

  Wrapper de <Modal modeless> : déplaçable, redimensionnable, sans voile ni capture de clic ; l'Accueil
  (table, inspecteur, progression) reste utilisable derrière. Une seule fenêtre à la fois : en ouvrir une
  autre remplace celle-ci (voir windowsModel.ts).

  Clés de montage :
    - `id`  : la fenêtre est recréée (taille, focus, titre) quand on passe d'un outil à un autre ;
    - `seq` : seul le CONTENU est remonté quand la même fenêtre est rouverte sur une autre section
      (les pages lisent `navMemory` à leur initialisation), sans déplacer la fenêtre.

  Ancres (lot 3) : `windows.pendingAnchor` est consommée ici, une fois le contenu (re)monté ou si la fenêtre
  était déjà affichée : scroll + surlignage de l'ancre, ou haut de la fenêtre si elle est absente.
-->
<script lang="ts">
  import { tick, type Component } from "svelte";
  import { SlidersHorizontal, Tags, ChartColumnDecreasing, Settings as SettingsIcon, Terminal, Info } from "@lucide/svelte";
  import { Modal } from "$components/base";
  import { windows } from "$lib/stores/app/windows.svelte";
  import { WINDOW_META, type WindowId } from "$lib/stores/app/windowsModel";
  import { goToAnchor } from "$lib/searchHighlight";
  import EncodingSettings from "$components/encoding/EncodingSettings.svelte";
  import RenamingSettings from "$components/renaming/RenamingSettings.svelte";
  import Dashboard from "$components/dashboard/Dashboard.svelte";
  import Settings from "$components/setting/Settings.svelte";
  import LogConsole from "$components/Log/LogConsole.svelte";
  import AboutTab from "$components/setting/AboutTab.svelte";

  const ICONS: Record<WindowId, Component<any>> = {
    encoding: SlidersHorizontal,
    renaming: Tags,
    stats: ChartColumnDecreasing,
    settings: SettingsIcon,
    logs: Terminal,
    about: Info,
  };

  const GAP = 8; // marge sous la barre de titre

  /** Position initiale : centrée, juste sous la barre de titre (Modal la recadre dans la fenêtre). */
  function initialPosition(width: number) {
    const bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--titlebar-h")) || 40;
    return { x: Math.max(12, Math.round((window.innerWidth - width) / 2)), y: bar + GAP };
  }

  const cur = $derived(windows.current);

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
  {@const width = Math.min(meta.width, window.innerWidth - 24)}
  {#key id}
    <Modal
      modeless
      flush
      title={meta.title}
      icon={ICONS[id]}
      {width}
      height={meta.height}
      resizable={{ minWidth: meta.minWidth, minHeight: meta.minHeight }}
      position={initialPosition(width)}
      onclose={() => void windows.requestClose(id)}
    >
      <div class="window-host" role="region" aria-label={meta.title} data-app-window={id} bind:this={hostEl}>
        {#key windows.seq}
          {#if id === "encoding"}
            <EncodingSettings />
          {:else if id === "renaming"}
            <RenamingSettings onClose={() => void windows.requestClose("renaming")} />
          {:else if id === "stats"}
            <Dashboard />
          {:else if id === "settings"}
            <Settings />
          {:else if id === "logs"}
            <LogConsole />
          {:else if id === "about"}
            <AboutTab />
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
