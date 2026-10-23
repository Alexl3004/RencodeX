<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    title: string;
    description?: string;
    /** Boutons à droite du titre (export…). */
    actions?: Snippet;
    children?: Snippet;
  }

  let { title, description, actions, children }: Props = $props();
</script>

<!-- Page de statistiques : titre + description, puis des blocs (<StatGrid>, <SettingGroup>…).
     Sert aussi de conteneur de requêtes (@container) à ses enfants. -->
<section class="dp">
  <header class="dp-head">
    <div class="dp-titles">
      <h2 class="dp-title">{title}</h2>
      {#if description}<p class="dp-desc">{description}</p>{/if}
    </div>
    {#if actions}<div class="dp-actions">{@render actions()}</div>{/if}
  </header>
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
    gap: var(--sp-7);
    container-type: inline-size;
  }
  .dp-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--sp-5);
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
  }
  .dp-titles { min-width: 0; }
  .dp-title { margin: 0 0 6px; font-size: var(--fs-lg); font-weight: 600; letter-spacing: -0.02em; color: var(--color-text); }
  .dp-desc { margin: 0; max-width: 560px; font-size: var(--fs-sm); line-height: 1.6; color: var(--color-subtext); }
  .dp-actions { display: flex; align-items: center; gap: var(--sp-3); flex-shrink: 0; align-self: center; }
</style>
