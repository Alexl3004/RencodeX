<!-- TmdbAttribution.svelte — mention d'attribution exigée par TMDB (Paramètres › Détection ET Aide › À propos).
     Texte anglais officiel, inchangé, puis sa traduction. Source unique : `detectionModel.ts`.
     ⚠ Logo TMDB : à ajouter AVANT diffusion dans `static/brand/tmdb.svg` (fichier non fourni, voir CONTEXT.md §6.6),
     puis l'afficher ici au-dessus du texte. -->
<script lang="ts">
  import { TMDB_ATTRIBUTION_EN, TMDB_ATTRIBUTION_FR } from "#lib/stores/prefs/detectionModel";

  /** Une seule ligne discrète, en bas de page. */
  let { inline = false }: { inline?: boolean } = $props();
</script>

<div class={["tmdb-attribution", inline && "tmdb-attribution--inline"]}>
  <p class="en" lang="en">{TMDB_ATTRIBUTION_EN}</p>
  <p class="fr" lang="fr">{TMDB_ATTRIBUTION_FR}</p>
</div>

<style>
  .tmdb-attribution { display: flex; flex-direction: column; gap: var(--sp-1, 4px); }
  p { margin: 0; font-size: var(--fs-sm); color: var(--color-text); }
  .tmdb-attribution--inline { flex-flow: row wrap; gap: 0 var(--sp-3); }
  .tmdb-attribution--inline p { font-size: var(--fs-xs); color: var(--color-subtext); }
  .fr { color: var(--color-text-muted, var(--color-text)); }
</style>
