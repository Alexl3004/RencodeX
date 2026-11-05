<!-- OpenSubtitlesAttribution.svelte — mention d'attribution OpenSubtitles (Paramètres › OpenSubtitles).
     Texte anglais, inchangé, puis sa traduction. Source unique : `opensubtitlesModel.ts` (⚠ formulation à vérifier sur le site).
     ⚠ Logo : à déposer à la main dans `static/brand/opensubtitles.svg` (non fourni) puis à afficher ici ; texte seul en attendant. -->
<script lang="ts">
  import { OS_ATTRIBUTION_EN, OS_ATTRIBUTION_FR } from "#lib/stores/prefs/opensubtitlesModel";
</script>

<div class="os-attribution">
  <p class="en" lang="en">{OS_ATTRIBUTION_EN}</p>
  <p class="fr" lang="fr">{OS_ATTRIBUTION_FR}</p>
</div>

<style>
  .os-attribution { display: flex; flex-direction: column; gap: var(--sp-1, 4px); }
  p { margin: 0; font-size: var(--fs-sm); color: var(--color-text); }
  .fr { color: var(--color-text-muted, var(--color-text)); }
</style>
