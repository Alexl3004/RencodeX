<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    title: string;
    /** Conservé pour compatibilité des appelants ; non affiché. */
    description?: string;
    /** Boutons à droite du titre (export…). */
    actions?: Snippet;
    children?: Snippet;
  }

  let { title, actions, children }: Props = $props();
</script>

<!-- Page de statistiques : blocs (<StatGrid>, <SettingGroup>…).
     Sert aussi de conteneur de requêtes (@container) à ses enfants. -->
<section class="dp" aria-label={title}>
  {#if actions}<div class="dp-actions">{@render actions()}</div>{/if}
  {@render children?.()}
</section>

<style>
  .dp {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    padding: var(--win-pad-page, 24px 24px 32px);
    display: flex;
    flex-direction: column;
    gap: var(--win-gap, var(--sp-7));
    container-type: inline-size;
  }
  .dp-actions { display: flex; align-items: center; gap: var(--sp-3); flex-shrink: 0; align-self: flex-end; }
</style>
