<!--
  MenuBar.svelte — barre de menus (Encodage · Nommage · Statistiques · Paramètres · Aide), dans la barre de titre.

  Chaque entrée ouvre une fenêtre d'outil (voir windows.svelte.ts) sur la section voulue. Les menus sont des <Menu>
  du design system ; ce composant ajoute le comportement d'une barre de menus Windows :
    - un menu ouvert : le survol d'un autre titre bascule dessus, ← / → aussi ;
    - ↓ sur un titre ouvre son menu ; ← / → déplacent le focus entre titres (menus fermés) ;
    - Échap / clic en dehors referme et rend le focus au titre.
  Le fond du <Menu> couvre la barre : le survol est donc détecté par position (pointermove), pas par les boutons.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { Button, Menu, MenuItem } from "$components/base";
  import { windows } from "$lib/stores/app/windows.svelte";
  import { tour } from "$lib/stores/app/tour.svelte";
  import { MENUS, type MenuAction, type MenuId } from "$lib/stores/app/windowsModel";

  let openMenu = $state<{ id: MenuId; x: number; y: number } | null>(null);
  let barEl = $state<HTMLElement | null>(null);
  const isOpen = $derived(openMenu !== null);
  const def = $derived(openMenu ? MENUS.find((m) => m.id === openMenu!.id) ?? null : null);

  function trigger(id: MenuId): HTMLElement | null {
    return barEl?.querySelector<HTMLElement>(`[data-menu-trigger="${id}"]`) ?? null;
  }

  function show(id: MenuId) {
    const r = trigger(id)?.getBoundingClientRect();
    if (r) openMenu = { id, x: r.left, y: r.bottom + 2 };
  }

  /** Ferme le menu ; `restore` rend le focus à son titre (Échap, clic en dehors). */
  async function hide(restore: boolean) {
    const id = openMenu?.id;
    openMenu = null;
    if (restore && id) {
      await tick();
      trigger(id)?.focus({ preventScroll: true });
    }
  }

  async function pick(action: MenuAction) {
    openMenu = null; // sans rendre le focus : la fenêtre qui s'ouvre le prend
    if (action.kind === "window") {
      // `open` consulte la garde de la fenêtre remplacée / remontée (ex. token Discord non enregistré).
      void windows.open({ id: action.id, section: action.section, anchor: action.anchor });
    } else if (await windows.requestClose()) {
      tour.start(); // la visite part de l'Accueil : seulement si la fenêtre ouverte a pu être fermée
    }
  }

  function neighbour(id: MenuId, delta: number): MenuId {
    const i = MENUS.findIndex((m) => m.id === id);
    return MENUS[(i + delta + MENUS.length) % MENUS.length].id;
  }

  // Menu ouvert : bascule au survol d'un autre titre et aux flèches ← / → (phase de capture : <Menu> consomme les flèches).
  $effect(() => {
    if (!isOpen) return;
    const onMove = (e: PointerEvent) => {
      for (const m of MENUS) {
        const r = trigger(m.id)?.getBoundingClientRect();
        if (!r) continue;
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          if (openMenu && openMenu.id !== m.id) show(m.id);
          return;
        }
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (!openMenu || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      e.stopPropagation();
      show(neighbour(openMenu.id, e.key === "ArrowRight" ? 1 : -1));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("keydown", onKey, true);
    };
  });

  // Menus fermés : ↓ ouvre, ← / → déplacent le focus d'un titre à l'autre.
  function onBarKeydown(e: KeyboardEvent) {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-menu-trigger]");
    if (!el || openMenu) return;
    const id = el.dataset.menuTrigger as MenuId;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      show(id);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      trigger(neighbour(id, e.key === "ArrowRight" ? 1 : -1))?.focus();
    }
  }

  // Écouteur posé en code : <nav> n'est pas un élément interactif (pas d'attribut onkeydown sans avertissement a11y).
  $effect(() => {
    const el = barEl;
    if (!el) return;
    el.addEventListener("keydown", onBarKeydown);
    return () => el.removeEventListener("keydown", onBarKeydown);
  });
</script>

<nav class="menubar" aria-label="Menus" bind:this={barEl}>
  {#each MENUS as m (m.id)}
    <Button
      variant="ghost"
      size="sm"
      class="menubar-trigger"
      data-menu-trigger={m.id}
      data-tour={m.dataTour}
      aria-haspopup="menu"
      aria-expanded={openMenu?.id === m.id}
      onclick={() => (openMenu?.id === m.id ? void hide(true) : show(m.id))}
    >{m.label}</Button>
  {/each}
</nav>

{#if openMenu && def}
  {#key openMenu.id}
    <Menu x={openMenu.x} y={openMenu.y} label={def.label} onclose={() => void hide(true)}>
      {#each def.entries as entry (entry.label)}
        <MenuItem onclick={() => void pick(entry.action)}>{entry.label}</MenuItem>
      {/each}
    </Menu>
  {/key}
{/if}

<style>
  .menubar { display: flex; align-items: center; align-self: center; gap: 2px; }
  /* Titres de menu : discrets, sans cadre (style barre de menus Windows 11) ; le bouton ghost fournit survol et focus. */
  .menubar :global(.menubar-trigger) {
    min-height: 28px;
    padding: 0 10px;
    border-color: transparent;
    border-radius: var(--r-card);
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    white-space: nowrap;
  }
  .menubar :global(.menubar-trigger:hover),
  .menubar :global(.menubar-trigger[aria-expanded="true"]) {
    background: color-mix(in srgb, var(--color-text) 8%, transparent);
    color: var(--color-text);
  }
  .menubar :global(.menubar-trigger:focus-visible) {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }
</style>
