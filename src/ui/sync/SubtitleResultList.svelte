<!--
  SubtitleResultList — résultats OpenSubtitles d'un fichier, un seul choisi : version, ce qui prouve la correspondance,
  téléchargements ; le résultat choisi montre aussi sa cadence et son origine. Choisir ne télécharge rien.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { languageLabel } from "#lib/stores/prefs/opensubtitlesModel";
  import { flagsOf, formatDownloads, formatRating, formatUploadDate, type SearchTarget, type SubtitleSearchResult } from "#lib/subtitles/searchModel";
  import { drifts, foundWork, fpsText, matchLabel, matchOf, releaseName } from "#lib/subtitles/finderModel";

  let { results, selected, target, fps, saveHint, onpick, onsave }: {
    results: readonly SubtitleSearchResult[];
    selected: SubtitleSearchResult | null;
    target: SearchTarget;
    /** Cadence de la vidéo. */
    fps: number;
    /** Pourquoi « Enregistrer sous » est indisponible ; `null` = disponible. */
    saveHint: string | null;
    onpick: (r: SubtitleSearchResult) => void;
    onsave: (r: SubtitleSearchResult) => Promise<void>;
  } = $props();

  let listEl = $state<HTMLElement | null>(null);
  let saving = $state(false);

  function onkeydown(e: KeyboardEvent, at: number) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const to = at + (e.key === "ArrowDown" ? 1 : -1);
    if (!results[to]) return;
    onpick(results[to]);
    listEl?.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus();
  }

  async function save(r: SubtitleSearchResult) {
    saving = true;
    try { await onsave(r); } finally { saving = false; }
  }

  const origin = (r: SubtitleSearchResult) => [formatUploadDate(r.upload_date), r.uploader_name && `par ${r.uploader_name}`].filter(Boolean).join(", ");
</script>

<div role="radiogroup" aria-label="Sous-titres trouvés" bind:this={listEl}>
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
          <span><span class={["sr-match", `sr-match--${match}`]}>{matchLabel(match, target)}{found ? ` : ${found}` : ""}</span>, {formatDownloads(r.download_count)}{flags.length ? `, ${flags.join(", ")}` : ""}</span>
        </span>
      </Button>
      {#if on}
        <dl class="sr-more">
          <dt>Cadence</dt><dd class:sr-warn={drifts(r.fps, fps)}>{fpsText(r.fps, fps)}</dd>
          <dt>Envoyé le</dt><dd>{origin(r)}</dd>
          {#if r.votes > 0}<dt>Note</dt><dd>{formatRating(r.ratings, r.votes)}</dd>{/if}
        </dl>
        <Button variant="ghost" size="sm" class="sr-save" busy={saving} disabled={!!saveHint} title={saveHint ?? "Garder une copie du fichier de sous-titres sur le disque"} onclick={() => void save(r)}>Enregistrer sous…</Button>
      {/if}
    </div>
  {/each}
</div>

<style>
  .sr { border-bottom: 1px solid var(--color-border); color: var(--color-subtext); }
  .sr--on { background: var(--row-selected); color: var(--color-text); }
  .sr :global(.btn-bare.sr-pick) { display: grid; grid-template-columns: 16px 40px minmax(0, 1fr); align-items: start; gap: var(--sp-4); width: 100%; padding: var(--sp-5) var(--sp-6); text-align: left; color: inherit; }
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
  .sr-match--check, .sr-warn { color: var(--color-warning); }
  /* Aligné sous le nom : pastille, langue et leurs deux écarts. */
  .sr-more, .sr :global(.btn.sr-save) { margin-left: calc(var(--sp-6) + 56px + 2 * var(--sp-4)); }
  .sr-more { display: grid; grid-template-columns: 72px minmax(0, 1fr); gap: var(--sp-1) var(--sp-4); margin-block: 0; margin-right: var(--sp-6); font-size: var(--fs-xs); line-height: 1.42; user-select: text; }
  .sr-more dd { margin: 0; }
  .sr :global(.btn.sr-save) { margin-block: var(--sp-3) var(--sp-4); transform: translateX(calc(var(--sp-4) * -1)); }
</style>
