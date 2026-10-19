<script lang="ts">
  import type { Component } from "svelte";

  interface Props {
    icon?: Component<any>;
    label?: string;
    sub: string;
  }

  let { icon: Icon, label, sub }: Props = $props();
</script>

<div class="de">
  {#if Icon}<Icon class="w-10 h-10 text-subtext2" />{/if}
  {#if label}<span class="de-label">{label}</span>{/if}
  <span class="de-sub">{sub}</span>
</div>

<style>
  .de {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 64px 24px;
    text-align: center;
  }
  .de-label { margin-top: 6px; font-size: var(--fs-lg); font-weight: 500; color: var(--color-subtext); }
  .de-sub { max-width: 320px; font-size: var(--fs-sm); line-height: 1.6; color: var(--color-subtext2); }
</style>
