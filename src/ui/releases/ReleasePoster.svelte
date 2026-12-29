<!-- ReleasePoster — affiche d'une sortie, ou monogramme si elle manque ou ne se charge pas. Taille donnée par le parent (`--poster-w`, `--poster-h`). -->
<script lang="ts">
  import { fadeIn } from "#lib/actions/fadeIn";
  import { monogram } from "#lib/fileTable/rowModel";

  let { title, poster }: { title: string; poster?: string } = $props();

  /** Adresse qui a échoué (hors ligne, affiche retirée) : une nouvelle adresse est de nouveau essayée. */
  let broken = $state<string | null>(null);
</script>

<span class="rp" aria-hidden="true">
  {#if poster && poster !== broken}
    <img use:fadeIn src={poster} alt="" draggable="false" loading="lazy" referrerpolicy="no-referrer" onerror={() => (broken = poster)} />
  {:else}{monogram(title)}{/if}
</span>

<style>
  .rp {
    flex: none; display: grid; place-items: center; width: var(--poster-w); height: var(--poster-h); overflow: hidden;
    background: var(--color-layer-3); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
    font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext);
  }
  .rp img { display: block; width: 100%; height: 100%; object-fit: cover; }
</style>
