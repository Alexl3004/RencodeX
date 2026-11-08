<script lang="ts">
  import type { Snippet } from "svelte";
  import Card from "./Card.svelte";

  interface Props {
    title: string;
    description?: string;
    /** « danger » : titre en couleur d'erreur (remise à zéro…). */
    tone?: "default" | "danger";
    /** Carte avec marges internes (contenu libre) ; sinon sans marges, pour une suite de <SettingRow>. */
    padded?: boolean;
    class?: string;
    /** Barre d'outils entre l'en-tête et la carte (filtres, menus) : hors de la carte, donc ses menus ne sont pas rognés. */
    toolbar?: Snippet;
    children?: Snippet;
  }

  let { title, description, tone = "default", padded = false, class: cls = "", toolbar, children }: Props = $props();
</script>

<!-- Groupe de réglages façon Windows 11 : titre et description AU-DESSUS, puis une carte de lignes. -->
<section class={["sg", tone === "danger" && "sg--danger", cls]}>
  <header class="sg-head">
    <h3 class="sg-title">{title}</h3>
    {#if description}<p class="sg-desc">{description}</p>{/if}
  </header>
  {#if toolbar}<div class="sg-toolbar">{@render toolbar()}</div>{/if}
  <Card flush={!padded}>{@render children?.()}</Card>
</section>

<style>
  .sg { display: flex; flex-direction: column; gap: var(--sp-4); }
  .sg-head { padding: 0 var(--sp-1); }
  .sg-title { margin: 0; font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); }
  .sg-desc { margin: 2px 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .sg-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-4); }
  .sg--danger .sg-title { color: var(--color-danger); }
</style>
