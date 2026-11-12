<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    title: string;
    /** Conservé pour compatibilité des appelants ; non affiché. */
    description?: string;
    class?: string;
    children?: Snippet;
  }

  let { title, class: cls = "", children }: Props = $props();
</script>

<!-- Page de réglages : une suite de <SettingGroup>. `title` = nom accessible de la région (la barre de titre de la fenêtre porte déjà « Groupe › Section »). -->
<section class={["sp", cls]} aria-label={title}>
  {@render children?.()}
</section>

<style>
  /* Largeur de lecture bornée (880 px), comme une page de Paramètres : les contrôles à droite restent près de leur libellé. */
  .sp { width: 100%; max-width: 880px; box-sizing: border-box; padding: var(--win-pad-page, 28px 32px 40px); display: flex; flex-direction: column; gap: var(--win-gap, 24px); }
</style>
