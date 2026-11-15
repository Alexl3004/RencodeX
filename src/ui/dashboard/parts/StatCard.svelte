<script lang="ts">
  import type { Component, Snippet } from "svelte";

  type Tone = "default" | "accent" | "success" | "warn";

  interface Props {
    label: string;
    icon?: Component<any>;
    /** Couleur de la valeur seulement : la carte reste neutre. */
    tone?: Tone;
    /** md : valeur de 20 px ; lg : grande valeur ; text : valeur textuelle (nom de réglage), une ligne. */
    size?: "md" | "lg" | "text";
    /** Ligne de détail sous la valeur. */
    sub?: string;
    /** Infobulle de la ligne de détail. */
    subTitle?: string;
    /** Valeur (texte ou <Num>). */
    children?: Snippet;
    /** Suffixe atténué à côté de la valeur (« / 12 »). */
    unit?: Snippet;
  }

  let { label, icon: Icon, tone = "default", size = "md", sub, subTitle, children, unit }: Props = $props();
</script>

<div class={["sc", size === "lg" && "sc--lg", size === "text" && "sc--text"]}>
  <div class="sc-label">
    {#if Icon}<Icon class="ico" />{/if}
    <span>{label}</span>
  </div>
  <div
    class={[
      "sc-value",
      tone === "accent" && "sc-value--accent",
      tone === "success" && "sc-value--success",
      tone === "warn" && "sc-value--warn",
    ]}
  >
    {@render children?.()}
    {#if unit}<span class="sc-unit">{@render unit()}</span>{/if}
  </div>
  {#if sub}<div class="sc-sub" title={subTitle}>{sub}</div>{/if}
</div>

<style>
  .sc {
    display: flex;
    flex-direction: column;
    gap: var(--sc-gap, var(--sp-4));
    min-width: 0;
    padding: var(--sc-pad, var(--sp-5) var(--sp-6));
    /* Cellule posée sur la page (pas de carte) : le filet vient de la grille parente (StatGrid). */
    background: var(--color-layer-0);
  }
  .sc-label {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .sc-value {
    font-size: var(--sc-value-size, var(--fs-display));
    font-weight: 600;
    line-height: 1.1;
    color: var(--color-text);
    font-variant-numeric: tabular-nums;
    transition: color calc(0.15s * var(--motion-scale, 1));
  }
  .sc--lg .sc-value { font-size: var(--sc-value-size-lg, clamp(22px, 4cqi, 32px)); }
  .sc--text .sc-value {
    font-size: var(--sc-value-size, var(--fs-lg));
    line-height: 1.3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sc-value--accent { color: var(--color-accent); }
  .sc-value--success { color: var(--color-success); }
  .sc-value--warn { color: var(--color-warning); }
  .sc-unit { margin-left: var(--sp-1); font-size: var(--fs-sm); font-weight: 400; color: var(--color-subtext2); }
  .sc-sub { font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
