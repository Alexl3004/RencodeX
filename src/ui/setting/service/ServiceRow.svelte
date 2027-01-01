<!-- ServiceRow.svelte — ligne d'un panneau : libellé et précision à gauche, valeur ou contrôle à droite. Les lignes se partagent la hauteur libre. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { HelpTip } from "#components/base";

  let { label, detail, time, tone, wrap = false, stacked = false, disabled = false, scope, help, children }: {
    label: string;
    detail?: string;
    /** Heure ou moment, en tête de ligne. */
    time?: string;
    tone?: "error" | "warn";
    /** Précision sur plusieurs lignes au lieu d'être coupée. */
    wrap?: boolean;
    /** Contrôle sous le texte, sur toute la largeur. */
    stacked?: boolean;
    disabled?: boolean;
    /** Portée du réglage, après la précision (fiche d'un préréglage). */
    scope?: string;
    /** Bulle d'aide après le libellé. */
    help?: string;
    children?: Snippet;
  } = $props();
</script>

<div class={["svr", stacked && "svr--stacked", disabled && "svr--off"]}>
  {#if time}<span class={["svr-time", !/^\d/.test(time) && "svr-time--word"]}>{time}</span>{/if}
  <span class="svr-text">{label}{#if help}{" "}<HelpTip title={label} text={help} />{/if}{#if detail || scope}<small class={[tone, wrap && "wrap"]} title={wrap ? undefined : detail}>{detail}{#if scope}<span class={["svr-scope", detail && "svr-scope--after"]}>{scope}</span>{/if}</small>{/if}</span>
  {@render children?.()}
</div>

<style>
  .svr {
    flex: 1 0 auto; display: flex; align-items: center; gap: var(--sp-5); min-width: 0;
    min-height: calc(var(--ctl-h-lg) + var(--sp-2)); max-height: calc(var(--ctl-h-lg) * 3); padding: var(--sp-2) 0;
    border-top: 1px solid var(--color-border); font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text);
  }
  .svr--stacked { flex: 0 0 auto; flex-direction: column; align-items: stretch; justify-content: center; gap: var(--sp-3); max-height: none; padding: var(--sp-4) 0; }
  .svr--stacked .svr-text { flex: none; }
  .svr-time { flex: none; width: var(--ctl-h-lg); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .svr-time--word { width: calc(var(--ctl-h-lg) * 1.5); }
  .svr-text { flex: 1 1 0; min-width: 0; }
  small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  small.error { color: var(--color-danger); }
  small.warn { color: var(--color-warning); }
  small.wrap { white-space: normal; }
  .svr-scope { display: inline-block; padding: 0 var(--sp-3); border: 1px solid var(--color-border2); border-radius: var(--r-ctl); }
  .svr-scope--after { margin-left: var(--sp-3); }
  .svr--off .svr-text { color: var(--color-subtext); }
</style>
