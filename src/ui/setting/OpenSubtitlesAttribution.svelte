<!-- OpenSubtitlesAttribution.svelte — mention d'attribution OpenSubtitles (Paramètres › OpenSubtitles).
     Texte anglais, inchangé, puis sa traduction. Source unique : `opensubtitlesModel.ts` (⚠ formulation à vérifier sur le site).
     ⚠ Logo : à déposer à la main dans `static/brand/opensubtitles.svg` (non fourni) puis à afficher ici ; texte seul en attendant. -->
<script lang="ts">
  import { OS_ATTRIBUTION_EN, OS_ATTRIBUTION_FR } from "#lib/stores/prefs/opensubtitlesModel";

  /** Une seule ligne discrète, en bas de page. */
  let { inline = false }: { inline?: boolean } = $props();
</script>

<div class={["os-attribution", inline && "os-attribution--inline"]}>
  <p class="en" lang="en">{OS_ATTRIBUTION_EN}</p>
  <p class="fr" lang="fr">{OS_ATTRIBUTION_FR}</p>
</div>

<style>
  .os-attribution { display: flex; flex-direction: column; gap: var(--sp-1, 4px); }
  p { margin: 0; font-size: var(--fs-sm); color: var(--color-text); }
  .os-attribution--inline { flex-flow: row wrap; gap: 0 var(--sp-3); }
  .os-attribution--inline p { font-size: var(--fs-xs); color: var(--color-subtext); }
  .fr { color: var(--color-text-muted, var(--color-text)); }
</style>
