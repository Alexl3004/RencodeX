<!-- ReleasePoster — affiche d'une sortie, ou monogramme si elle manque ou ne se charge pas. Taille donnée par le parent (`--poster-w`, `--poster-h`). `mark` : étiquette dans le coin (« Début », « Fin »), à redire en texte à côté. -->
<script lang="ts">
  import { fadeIn } from "#lib/actions/fadeIn";
  import { monogram } from "#lib/fileTable/rowModel";

  let { title, poster, mark = "" }: { title: string; poster?: string; mark?: string } = $props();

  /** Adresse qui a échoué (hors ligne, affiche retirée) : une nouvelle adresse est de nouveau essayée. */
  let broken = $state<string | null>(null);
</script>

<span class="rp" aria-hidden="true">
  {#if poster && poster !== broken}
    <img use:fadeIn src={poster} alt="" draggable="false" loading="lazy" referrerpolicy="no-referrer" onerror={() => (broken = poster)} />
  {:else}{monogram(title)}{/if}
  {#if mark}<span class="rp-mark">{mark}</span>{/if}
</span>

<style>
  .rp {
    position: relative; flex: none; display: grid; place-items: center; width: var(--poster-w); height: var(--poster-h); overflow: hidden;
    background: var(--color-layer-3); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
    font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext);
  }
  .rp-mark {
    position: absolute; left: 0; bottom: 0; padding: 1px var(--sp-2) 1px 3px; border-top-right-radius: var(--r-ctl);
    font-size: var(--fs-2xs); font-weight: 400; line-height: 14px; color: var(--color-text); background: var(--color-layer-1);
  }
  /* Affiches réduites (ReleasesWindow, même seuil) : « Début » tient tout juste. */
  @container releases (max-width: 1000px) {
    .rp-mark { padding-inline: 1px; letter-spacing: -0.02em; }
  }
  .rp img { display: block; width: 100%; height: 100%; object-fit: cover; }
</style>
