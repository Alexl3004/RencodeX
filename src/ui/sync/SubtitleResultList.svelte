<!--
  SubtitleResultList — résultats OpenSubtitles d'un fichier, un seul choisi : version, ce qui prouve la correspondance,
  téléchargements. Le détail du résultat choisi est à côté (SubtitleDetail). Choisir ne télécharge rien.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { languageLabel } from "#lib/stores/prefs/opensubtitlesModel";
  import { flagsOf, formatDownloads, type SearchTarget, type SubtitleSearchResult } from "#lib/subtitles/searchModel";
  import { foundWork, matchLabel, matchOf, releaseName } from "#lib/subtitles/finderModel";

  let { results, selected, target, onpick }: {
    results: readonly SubtitleSearchResult[];
    selected: SubtitleSearchResult | null;
    target: SearchTarget;
    onpick: (r: SubtitleSearchResult) => void;
  } = $props();

  let listEl = $state<HTMLElement | null>(null);

  function onkeydown(e: KeyboardEvent, at: number) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const to = at + (e.key === "ArrowDown" ? 1 : -1);
    if (!results[to]) return;
    onpick(results[to]);
    listEl?.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus();
  }
</script>

<div class="srl" role="radiogroup" aria-label="Sous-titres trouvés" bind:this={listEl}>
  {#each results as r, i (r.file_id)}
    {@const on = r.file_id === selected?.file_id}
    {@const match = matchOf(r, target)}
    {@const found = match === "check" ? foundWork(r) : ""}
    {@const flags = flagsOf(r).filter((f) => f.key !== "moviehash_match").map((f) => f.label)}
    <div class={["sr", on && "sr--on"]}>
      <Button variant="bare" class="sr-pick" role="radio" aria-checked={on} tabindex={on || (!selected && i === 0) ? 0 : -1} onclick={() => onpick(r)} onkeydown={(e: KeyboardEvent) => onkeydown(e, i)}>
        <span class={["sr-dot", on && "sr-dot--on"]} aria-hidden="true"></span>
        <span class="sr-lang" title={languageLabel(r.language)}>{r.language.toLowerCase()}</span>
        <span class="sr-text">
          <span class="sr-name">{releaseName(r)}</span>
          <span><span class={["sr-match", `sr-match--${match}`]}>{matchLabel(match, target)}{found ? ` : ${found}` : ""}</span>{flags.length ? `, ${flags.join(", ")}` : ""}</span>
        </span>
        <span class="sr-count">{formatDownloads(r.download_count)}</span>
      </Button>
    </div>
  {/each}
</div>

<style>
  .srl { overflow: hidden; background: var(--color-layer-2); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .sr + .sr { border-top: 1px solid var(--color-border); }
  .sr { color: var(--color-subtext); }
  .sr--on { background: var(--row-selected); color: var(--color-text); }
  .sr :global(.btn-bare.sr-pick) { display: grid; grid-template-columns: 16px 32px minmax(0, 1fr) auto; align-items: center; gap: var(--sp-4); width: 100%; min-height: 52px; padding: var(--sp-4) var(--sp-5); text-align: left; color: inherit; }
  .sr:not(.sr--on) :global(.btn-bare.sr-pick:hover) { background: var(--hover-veil); }
  .sr :global(.btn-bare.sr-pick:focus-visible) { box-shadow: var(--sh-focus-ring); }
  .sr-dot { width: 16px; height: 16px; border: 1px solid var(--color-control-stroke); border-radius: 50%; }
  .sr-dot--on { border: 5px solid var(--color-accent-fill); }
  .sr-lang { font-size: var(--fs-sm); font-weight: 600; line-height: 1.25; color: var(--color-text); }
  .sr-text { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; font-size: var(--fs-xs); line-height: 1.42; }
  .sr-name { font-size: var(--fs-sm); line-height: 1.25; overflow-wrap: anywhere; color: var(--color-text); }
  .sr--on .sr-name { font-weight: 600; }
  .sr-match { color: var(--color-text); }
  .sr-match--file { color: var(--color-success); }
  .sr-match--check { color: var(--color-warning); }
  .sr-count { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
</style>
