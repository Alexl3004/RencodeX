<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    title: string;
    /** Conservé pour compatibilité des appelants ; non affiché. */
    description?: string;
    /** Page « desktop » : toute la largeur et toute la hauteur, sans défilement de page ; le contenu est une suite de
     *  <SettingColumn> côte à côte (`cols` colonnes). Sous 760 px de large, les colonnes s'empilent et la page défile. */
    fit?: boolean;
    /** Nombre de colonnes en mode `fit` (2 par défaut). */
    cols?: number;
    class?: string;
    children?: Snippet;
  }

  let { title, fit = false, cols = 2, class: cls = "", children }: Props = $props();
</script>

<!-- Page de réglages : une suite de <SettingGroup>. `title` = nom accessible de la région (la barre de titre de la fenêtre porte déjà « Groupe › Section »). -->
<section class={["sp", fit && "sp--fit", cls]} aria-label={title} style:--sp-cols={fit ? cols : undefined}>
  {@render children?.()}
</section>

<style>
  .sp { width: 100%; box-sizing: border-box; padding: var(--win-pad-page, 28px 32px 40px); display: flex; flex-direction: column; gap: var(--win-gap, 24px); }
  /* Page desktop : colonnes sur toute la largeur et la hauteur ; rien ne défile hors des listes (SettingGroup `fill`). */
  .sp--fit {
    height: 100%; min-height: 0; overflow: hidden;
    display: grid; grid-template-columns: repeat(var(--sp-cols, 2), minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); align-items: stretch;
    column-gap: var(--sp-7);
  }
  @container win (max-width: 760px) {
    .sp--fit { height: auto; overflow: visible; display: flex; flex-direction: column; }
  }
</style>
