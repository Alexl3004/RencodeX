<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    title: string;
    description?: string;
    class?: string;
    children?: Snippet;
  }

  let { title, description, class: cls = "", children }: Props = $props();
</script>

<!-- Page de réglages : titre + description, puis une suite de <SettingGroup>. -->
<section class={["sp", cls]}>
  <header class="sp-head">
    <h2 class="sp-title">{title}</h2>
    {#if description}<p class="sp-desc">{description}</p>{/if}
  </header>
  {@render children?.()}
</section>

<style>
  .sp { width: 100%; box-sizing: border-box; padding: var(--win-pad-page, 28px 32px 40px); display: flex; flex-direction: column; gap: var(--win-gap, 24px); }
  .sp-head { padding-bottom: var(--win-head-pb, 20px); border-bottom: 1px solid var(--color-border); }
  .sp-title { margin: 0 0 6px; font-size: var(--fs-lg); font-weight: 600; letter-spacing: -0.02em; color: var(--color-text); }
  .sp-desc { margin: 0; max-width: 560px; font-size: var(--fs-sm); line-height: 1.6; color: var(--color-subtext); }
</style>
