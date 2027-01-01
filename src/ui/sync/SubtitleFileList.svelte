<!--
  SubtitleFileList — colonne de gauche de « Rechercher des sous-titres » : un fichier par ligne, avec le sous-titre
  proposé ou ce qui manque. Épisodes d'une même œuvre : « É05 » suffit ; sinon le nom du fichier.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { languageLabel } from "#lib/stores/prefs/opensubtitlesModel";
  import { matchLabel, matchOf, shortRelease } from "#lib/subtitles/finderModel";
  import type { FinderRow } from "#lib/subtitles/subtitleFinder.svelte";

  let { rows, current, onshow }: { rows: readonly FinderRow[]; current: FinderRow | null; onshow: (index: number) => void } = $props();

  const numbered = $derived(rows.every((r) => r.target.episode !== null && r.group === rows[0]?.group));
  let listEl = $state<HTMLElement | null>(null);

  $effect(() => {
    void current?.file.path;
    listEl?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  });

  function text(r: FinderRow): { main: string; sub: string; warn?: boolean } {
    switch (r.state) {
      case "searching": return { main: "Recherche…", sub: "" };
      case "picked": return { main: `${languageLabel(r.chosen!.language)}, ${matchLabel(matchOf(r.chosen!, r.target), r.target).toLowerCase()}`, sub: shortRelease(r.chosen!) };
      case "added": return { main: "Ajouté", sub: r.chosen ? shortRelease(r.chosen) : "" };
      case "has": return { main: "Rien à ajouter", sub: `Contient déjà : ${languageLabel(r.language!).toLowerCase()}` };
      case "none": return { main: "Rien à ajouter", sub: "Votre choix" };
      case "locked": return { main: "Ajout impossible", sub: "Fichier déjà traité ou en cours" };
      case "error": return { main: "Recherche impossible", sub: r.error ?? "", warn: true };
      case "choose": return { main: "À choisir", sub: `${r.results.length} résultat${r.results.length > 1 ? "s" : ""}, aucun sûr`, warn: true };
      case "empty": return { main: "Aucun résultat", sub: "Vérifiez l'épisode ou la langue", warn: true };
    }
  }
</script>

<div class="sfl" bind:this={listEl} role="group" aria-label="Fichiers">
  {#each rows as r, i (r.file.path)}
    {@const on = r.file.path === current?.file.path}
    {@const t = text(r)}
    <Button variant="bare" class="sf {on ? 'sf--on' : ''} {numbered ? 'sf--ep' : ''}" aria-current={on ? "true" : undefined} title={r.file.filename} onclick={() => onshow(i)}>
      {#if numbered}<span class="sf-ep">É{String(r.target.episode).padStart(2, "0")}</span>{/if}
      <span class={["sf-text", on && "sf-text--on"]}>
        {#if !numbered}<span class="sf-main">{r.file.filename}</span>{/if}
        <span class={["sf-state", numbered && "sf-main", t.warn && "sf-warn"]}>{#if r.state === "searching"}<Loader size={12} />{/if}{t.main}</span>
        {#if t.sub}<span class="sf-sub">{t.sub}</span>{/if}
      </span>
    </Button>
  {/each}
</div>

<style>
  .sfl { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-4); overflow-y: auto; background: var(--color-layer-2); border-right: 1px solid var(--color-border); }
  .sfl :global(.btn-bare.sf) { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-4); flex: none; width: 100%; padding: var(--sp-4); text-align: left; border-radius: var(--r-ctl); }
  .sfl :global(.btn-bare.sf--ep) { grid-template-columns: 32px minmax(0, 1fr); }
  .sfl :global(.btn-bare.sf:hover) { background: var(--hover-veil); }
  .sfl :global(.btn-bare.sf:active) { background: var(--press-veil); }
  .sfl :global(.btn-bare.sf--on), .sfl :global(.btn-bare.sf--on:hover) { background: var(--row-selected); box-shadow: var(--sh-row-bar-strong); }
  .sfl :global(.btn-bare.sf:focus-visible) { box-shadow: var(--sh-focus-ring); }
  .sf-ep { font-size: var(--fs-sm); font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.42; color: var(--color-text); }
  .sf-text { display: flex; flex-direction: column; min-width: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .sf-text > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sf-text > .sf-state { display: flex; align-items: center; gap: var(--sp-3); }
  .sf-main { font-size: var(--fs-sm); color: var(--color-text); }
  .sf-warn { color: var(--color-warning); }
  /* Fond de sélection : le gris et la couleur d'alerte y passent sous 4,5:1 avec certains thèmes. */
  .sf-text--on, .sf-text--on > .sf-warn { color: var(--color-text); }
</style>
