<!-- ServiceRow.svelte — ligne d'un panneau : libellé et précision à gauche, valeur ou contrôle à droite. Les lignes se partagent la hauteur libre. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { HelpTip } from "#components/base";

  let { label, detail, time, tone, wrap = false, disabled = false, help, children }: {
    label: string;
    detail?: string;
    /** Heure, en tête de ligne. */
    time?: string;
    tone?: "error" | "warn";
    /** Précision sur plusieurs lignes au lieu d'être coupée. */
    wrap?: boolean;
    disabled?: boolean;
    /** Bulle d'aide après le libellé. */
    help?: string;
    children?: Snippet;
  } = $props();
</script>

<div class={["svr", disabled && "svr--off"]}>
  {#if time}<span class="svr-time">{time}</span>{/if}
  <span class="svr-text">{label}{#if help}{" "}<HelpTip title={label} text={help} />{/if}{#if detail}<small class={[tone, wrap && "wrap"]} title={wrap ? undefined : detail}>{detail}</small>{/if}</span>
  {@render children?.()}
</div>

<style>
  .svr {
    flex: 1 0 auto; display: flex; align-items: center; gap: var(--sp-5); min-width: 0;
    min-height: calc(var(--ctl-h-lg) + var(--sp-2)); max-height: calc(var(--ctl-h-lg) * 3); padding: var(--sp-2) 0;
    border-top: 1px solid var(--color-border); font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text);
  }
  .svr-time { flex: none; width: var(--ctl-h-lg); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .svr-text { flex: 1 1 0; min-width: 0; }
  small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  small.error { color: var(--color-danger); }
  small.warn { color: var(--color-warning); }
  small.wrap { white-space: normal; }
  .svr--off .svr-text { color: var(--color-subtext); }
</style>
