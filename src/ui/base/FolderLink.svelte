<!--
  FolderLink — texte d'un chemin dont Ctrl+clic (ou Ctrl+Entrée au clavier) ouvre le dossier dans l'Explorateur.
  Un clic simple ne fait rien : le texte reste sélectionnable. `path` = ce qui est ouvert (peut différer du texte affiché).
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { OPEN_FOLDER_HINT, isOpenClick, revealPath } from "#lib/revealPath";

  interface Props {
    path: string;
    /** Infobulle (défaut : le chemin). L'indication « Ctrl+clic » est ajoutée. */
    title?: string;
    class?: string;
    children?: Snippet;
  }
  let { path, title, class: cls = "", children }: Props = $props();

  const canOpen = $derived(path.trim() !== "");
  function onclick(e: MouseEvent) {
    if (!canOpen || !isOpenClick(e)) return;
    e.preventDefault();
    void revealPath(path);
  }
  function onkeydown(e: KeyboardEvent) {
    if (!canOpen || e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    void revealPath(path);
  }
</script>

<span
  class={cls}
  role="button"
  tabindex={canOpen ? 0 : -1}
  aria-disabled={!canOpen}
  title={canOpen ? `${title ?? path}\n${OPEN_FOLDER_HINT}` : title}
  {onclick}
  {onkeydown}
>{@render children?.()}</span>
