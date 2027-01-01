<!-- ServiceSteps.svelte — ce qui arrive, en colonnes égales : un intitulé, le résultat, et au besoin où le régler. -->
<script lang="ts">
  import { Button } from "#components/base";

  let { label, steps }: {
    label: string;
    steps: readonly { label: string; value: string; note?: string; action?: { label: string; run: () => void } }[];
  } = $props();
  const foot = $derived(steps.some((s) => s.action || s.note));
</script>

<ol class={["svt", foot && "svt--foot"]} aria-label={label}>
  {#each steps as s (s.label)}
    <li>
      <span class="svt-label">{s.label}</span>
      <b title={s.value}>{s.value}</b>
      {#if s.action}<Button variant="ghost" size="sm" onclick={s.action.run}>{s.action.label}</Button>
      {:else if s.note}<span class="svt-label">{s.note}</span>{/if}
    </li>
  {/each}
</ol>

<style>
  .svt { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-7); list-style: none; margin: 0; padding: var(--sp-5) 0 0; border-top: 1px solid var(--color-border); }
  /* Deux lignes de valeur réservées : rien ne bouge quand le texte change. */
  li { display: grid; grid-template-rows: auto minmax(2.84em, auto); justify-items: start; gap: var(--sp-2); min-width: 0; font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  .svt--foot li { grid-template-rows: auto minmax(2.84em, auto) minmax(var(--ctl-h-sm), auto); }
  li + li { padding-left: var(--sp-7); border-left: 1px solid var(--color-border); }
  b { font-weight: 600; overflow-wrap: anywhere; }
  .svt-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  li :global(.btn) { margin-left: calc(var(--sp-4) * -1); }
  @container win (max-width: 660px) {
    .svt { grid-template-columns: minmax(0, 1fr); gap: var(--sp-5); }
    li, .svt--foot li { grid-template-rows: none; }
    li + li { padding-left: 0; border-left: 0; }
  }
</style>
