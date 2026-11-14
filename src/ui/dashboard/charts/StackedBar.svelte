<!-- StackedBar.svelte — barre empilée (conservé / économisé, répartition des codecs) ou bande de qualité avec repère. -->
<script lang="ts">
  type Tone = "muted" | "accent" | "accent2" | "warn" | "danger" | "success";
  interface Segment { pct: number; tone: Tone; label?: string }

  interface Props {
    segments: readonly Segment[];
    /** Position (0–100) d'un repère vertical, ex. la moyenne sur la bande de qualité. */
    marker?: number;
    label: string;
  }

  let { segments, marker, label }: Props = $props();
</script>

<div class="sb" role="img" aria-label={label}>
  {#each segments as s, i (i)}
    {#if s.pct > 0}<span class={["sb-seg", `sb-seg--${s.tone}`]} style:width="{s.pct}%" title={s.label}></span>{/if}
  {/each}
  {#if marker !== undefined}<span class="sb-marker" style:left="{Math.max(0, Math.min(100, marker))}%"></span>{/if}
</div>

<style>
  .sb { position: relative; display: flex; height: 10px; border-radius: 5px; background: var(--color-track); }
  .sb-seg { height: 100%; }
  .sb-seg:first-child { border-radius: 5px 0 0 5px; }
  .sb-seg:last-of-type { border-radius: 0 5px 5px 0; }
  .sb-seg--muted { background: var(--color-muted); }
  .sb-seg--accent { background: var(--color-accent-fill); }
  .sb-seg--accent2 { background: var(--color-accent2); }
  .sb-seg--warn { background: var(--color-warning); opacity: 0.7; }
  .sb-seg--danger { background: var(--color-danger); opacity: 0.7; }
  .sb-seg--success { background: var(--color-success); opacity: 0.7; }
  .sb-marker { position: absolute; top: -3px; width: 3px; height: 16px; margin-left: -1px; background: var(--color-text); border-radius: 2px; }
</style>
