<!--
  FolderLink — texte d'un chemin dont Ctrl+clic (ou Ctrl+Entrée au clavier) ouvre le dossier dans l'Explorateur.
  Avec `items` (« Changer… »), un clic simple ou Entrée ouvre un petit menu, « Ouvrir le dossier » compris ; sans, il ne
  fait rien : le texte reste sélectionnable. `path` = ce qui est ouvert (peut différer du texte affiché).
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import Menu from "./Menu.svelte";
  import MenuItem from "./MenuItem.svelte";
  import { OPEN_FOLDER_HINT, isOpenClick, revealPath } from "#lib/revealPath";

  interface Props {
    path: string;
    /** Infobulle (défaut : le chemin). L'indication « Ctrl+clic » est ajoutée. */
    title?: string;
    class?: string;
    /** Entrées du menu, avant « Ouvrir le dossier ». */
    items?: readonly { label: string; onclick: () => void }[];
    /** Ouverture du dossier (défaut : Explorateur), par exemple pour le créer d'abord. */
    onopen?: () => void;
    children?: Snippet;
  }
  let { path, title, class: cls = "", items, onopen, children }: Props = $props();

  const canOpen = $derived(path.trim() !== "");
  const openIt = () => { if (onopen) onopen(); else void revealPath(path); };
  let menu = $state<{ x: number; y: number } | null>(null);
  function openMenu(el: EventTarget | null) {
    const r = (el as HTMLElement).getBoundingClientRect();
    menu = { x: r.left, y: r.bottom + 2 };
  }
  function pick(action: () => void) { menu = null; action(); }
  function onclick(e: MouseEvent) {
    if (!canOpen) return;
    if (isOpenClick(e)) { e.preventDefault(); openIt(); }
    else if (items) openMenu(e.currentTarget);
  }
  function onkeydown(e: KeyboardEvent) {
    if (!canOpen || e.key !== "Enter") return;
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); openIt(); }
    else if (items) { e.preventDefault(); e.stopPropagation(); openMenu(e.currentTarget); }
  }
</script>

<span
  class={cls}
  role="button"
  tabindex={canOpen ? 0 : -1}
  aria-disabled={!canOpen}
  aria-haspopup={items ? "menu" : undefined}
  aria-expanded={items ? menu !== null : undefined}
  title={canOpen ? `${title ?? path}\n${OPEN_FOLDER_HINT}` : title}
  {onclick}
  {onkeydown}
>{@render children?.()}</span>
{#if menu && items}
  <Menu x={menu.x} y={menu.y} label="Dossier de sortie" onclose={() => (menu = null)}>
    {#each items as it (it.label)}<MenuItem onclick={() => pick(it.onclick)}>{it.label}</MenuItem>{/each}
    <MenuItem onclick={() => pick(openIt)}>Ouvrir le dossier</MenuItem>
  </Menu>
{/if}
