<!-- DayDetailPanel.svelte — détail du jour choisi dans le calendrier d'activité (affiché sous le calendrier, dans l'encadré Activité).
  Sans jour choisi : une ligne d'invite (la hauteur ne saute pas trop quand on choisit un jour). -->
<script lang="ts">
  import { X } from "@lucide/svelte";
  import type { DayDetail } from "#lib/stores/app/dashboardModel";
  import { formatSize, frNum } from "#lib/utils";

  let { detail, onclose }: { detail: DayDetail | null; onclose?: () => void } = $props();

  const MAX_FILES = 4;
  const title = $derived(
    detail ? new Date(`${detail.date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "",
  );
  const shown = $derived(detail ? detail.files.slice(0, MAX_FILES) : []);
  const more = $derived(detail ? Math.max(0, detail.files.length - MAX_FILES) : 0);
</script>

{#if detail}
  <div class="dd" aria-live="polite">
    <div class="dd-head">
      <b>{title}</b>
      <button type="button" class="dd-x" aria-label="Fermer le détail du jour" title="Fermer" onclick={() => onclose?.()}><X class="w-3 h-3" aria-hidden="true" /></button>
    </div>
    {#if detail.files.length === 0 && detail.copyCount === 0}
      <p class="dd-empty">Aucune activité ce jour-là.</p>
    {:else}
      <dl class="dd-kpis">
        <div><dt>Économisés ce jour</dt><dd>{formatSize(detail.savedMb)}</dd></div>
        <div><dt>Cumul à cette date</dt><dd>{detail.cumulativeGb === null ? "—" : `${frNum(detail.cumulativeGb, detail.cumulativeGb >= 100 ? 0 : 1)} Go`}</dd></div>
        <div><dt>Fichiers</dt><dd>{detail.files.length}{#if detail.copyCount > 0}<span class="dd-sub"> + {detail.copyCount} copié{detail.copyCount > 1 ? "s" : ""}</span>{/if}</dd></div>
      </dl>
      {#if shown.length}
        <ul class="dd-list">
          {#each shown as f (f.name)}
            <li title={f.name}>
              <span class="dd-name">{f.name}</span>
              <span class="dd-num">{formatSize(f.savedMb)}</span>
              <span class="dd-pct">−{frNum(f.ratioPct, 0)} %</span>
            </li>
          {/each}
          {#if more > 0}<li class="dd-more">+ {more} autre{more > 1 ? "s" : ""} fichier{more > 1 ? "s" : ""}</li>{/if}
        </ul>
      {/if}
    {/if}
  </div>
{:else}
  <p class="dd-hint">Cliquez sur un jour du calendrier pour voir son détail.</p>
{/if}

<style>
  .dd { margin-top: var(--sp-4); padding: var(--sp-4) var(--sp-5); background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--radius-card); display: flex; flex-direction: column; gap: var(--sp-4); }
  .dd-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); }
  .dd-head b { font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); text-transform: capitalize; }
  .dd-x { display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: var(--radius-ctl); background: transparent; color: var(--color-subtext); }
  .dd-x:hover { background: var(--hover-veil); color: var(--color-text); }
  .dd-kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-4); margin: 0; }
  .dd-kpis dt { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .dd-kpis dd { margin: 0; font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .dd-sub { font-weight: 400; font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .dd-list { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--row-line); }
  .dd-list li { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: var(--sp-5); align-items: baseline; padding: 3px 0; border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); }
  .dd-list li:last-child { border-bottom: 0; }
  .dd-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .dd-num, .dd-pct { font-variant-numeric: tabular-nums; color: var(--color-subtext); white-space: nowrap; }
  .dd-more { display: block !important; color: var(--color-subtext2); }
  .dd-empty, .dd-hint { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .dd-hint { margin-top: var(--sp-4); }
</style>
