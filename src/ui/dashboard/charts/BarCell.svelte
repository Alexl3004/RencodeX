<!-- BarCell.svelte — valeur chiffrée sur une barre proportionnelle (cellule de tableau). -->
<script lang="ts">
  let { pct, label, tone = "accent" }: { pct: number; label: string; tone?: "accent" | "accent2" | "success" } = $props();
  const w = $derived(Math.max(0, Math.min(100, pct)));
</script>

<span class="bc">
  <span class={["bc-fill", `bc-fill--${tone}`]} style:width="{w}%"></span>
  <span class="bc-label">{label}</span>
</span>

<style>
  .bc { position: relative; display: block; height: 16px; line-height: 16px; min-width: 64px; background: var(--color-track); border-radius: 3px; overflow: hidden; }
  /* Opacité basse : le libellé (couleur du texte) reste ≥ 4,5:1 même quand l'accent est proche du texte (thèmes neutres). */
  .bc-fill { position: absolute; inset: 0 auto 0 0; opacity: 0.32; border-radius: 3px; }
  .bc-fill--accent { background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); }
  .bc-fill--accent2 { background: var(--color-accent2); }
  .bc-fill--success { background: var(--color-success); }
  .bc-label { position: relative; display: block; padding-left: 6px; white-space: nowrap; font-size: var(--fs-2xs); font-weight: 600; line-height: 16px; color: var(--color-text); font-variant-numeric: tabular-nums; }
</style>
