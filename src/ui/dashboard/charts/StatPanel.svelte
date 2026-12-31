<!-- StatPanel.svelte — bloc titré (sans encadré, séparé par les filets de la grille parente) de statistiques (titre à gauche, précision discrète à droite).
     `fill` : le bloc est une colonne qui prend la hauteur de sa rangée ; un enfant `.fill` (graphique, tableau) prend le reste.
     `actions` : remplace `sub` à droite du titre (ex. sélection et suppression dans l'historique). -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, sub, fill = false, actions, children }: { title: string; sub?: string; fill?: boolean; actions?: Snippet; children: Snippet } = $props();
</script>

<section class="sp" class:sp--fill={fill} aria-label={title}>
  <header class="sp-head" class:sp-head--act={!!actions}>
    <h4>{title}</h4>
    {#if actions}{@render actions()}{:else if sub}<span title={sub}>{sub}</span>{/if}
  </header>
  {@render children()}
</section>

<style>
  .sp { min-width: 0; padding: var(--sp-5); background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .sp--fill { min-height: 0; display: flex; flex-direction: column; }
  .sp-head { flex: none; display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-4); margin-bottom: var(--sp-4); }
  /* Avec actions : hauteur d'un contrôle sm, centrée, pour que l'en-tête ne bouge pas quand elles apparaissent. */
  .sp-head--act { align-items: center; margin-top: calc(-1 * var(--sp-2)); margin-bottom: var(--sp-2); }
  /* Le titre reste entier sur une ligne ; dans un bloc étroit, c'est la précision qui est coupée (infobulle). */
  h4 { flex: none; white-space: nowrap; margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .sp-head span { font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
</style>
