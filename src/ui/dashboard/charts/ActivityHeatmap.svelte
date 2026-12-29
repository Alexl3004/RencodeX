<!-- ActivityHeatmap.svelte — calendrier d'activité (une case = un jour, teinte = Go économisés), semaines en colonnes, lundi en haut.
  Cases = vrais <button> HTML (et non des <rect> SVG) : l'infobulle perso (GlobalTooltip, via `title`) fonctionne, et le clavier aussi.
  Clic / Entrée sur une case → `onselect(date)` ; reclic sur la case choisie → `onselect(null)`. Le détail du jour s'ouvre dans un volet flottant
  (DayDetailPanel, posé par StatsDashboard) ; le graphique cumulé en montre le repère. -->
<script lang="ts">
  import type { Heatmap } from "#lib/stores/app/dashboardModel";
  import { formatSize } from "#lib/utils";

  let { model, selected = null, onselect }: {
    model: Heatmap;
    selected?: string | null;
    /** Jour cliqué et position de sa case (le détail s'ouvre à côté) ; `null` = reclic sur le jour choisi. */
    onselect?: (date: string | null, anchor: DOMRect | null) => void;
  } = $props();

  const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  const DAYS = [{ row: 0, label: "L" }, { row: 2, label: "M" }, { row: 4, label: "V" }];
  const bestDate = $derived(model.best ? new Date(`${model.best.date}T12:00:00`) : null);

  const fmtDate = (d: string) =>
    new Date(`${d}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const filesLabel = (n: number) => `${n} fichier${n > 1 ? "s" : ""}`;
  /** Infobulle : la date, puis (jour actif seulement) le nombre de fichiers et le gain. */
  const tip = (c: Heatmap["cells"][number]) => {
    if (c.files === 0) return cap(fmtDate(c.date));
    const saved = c.savedMb > 0 ? ` · ${formatSize(c.savedMb)} économisés` : "";
    return `${cap(fmtDate(c.date))}\n${filesLabel(c.files)}${saved}`;
  };
</script>

<div class="hm">
  <div class="hm-cal">
  <div class="grid" role="group" aria-label="Calendrier d'activité : {model.activeDays} jours actifs sur {model.spanDays}" style:--weeks={model.weeks}>
    {#each model.months as m (m.col)}
      <span class="lbl lbl--month" style:grid-column={m.col + 2} style:grid-row="1">{MONTHS[m.month]}</span>
    {/each}
    {#each DAYS as d (d.row)}
      <span class="lbl lbl--day" style:grid-column="1" style:grid-row={d.row + 2}>{d.label}</span>
    {/each}
    {#each model.cells as c (c.date)}
      <!-- style-allow : case de 14 px (pastille de calendrier), pas un bouton de commande --><button
        type="button"
        class={["cell", `cell--${c.level}`, selected === c.date && "cell--sel"]}
        style:grid-column={c.col + 2}
        style:grid-row={c.row + 2}
        title={tip(c)}
        aria-label="{fmtDate(c.date)} : {c.files > 0 ? `${filesLabel(c.files)}${c.savedMb > 0 ? `, ${formatSize(c.savedMb)} économisés` : ''}` : 'aucune activité'}"
        aria-pressed={selected === c.date}
        onclick={(e) => onselect?.(selected === c.date ? null : c.date, selected === c.date ? null : e.currentTarget.getBoundingClientRect())}
      ></button>
    {/each}
  </div>
  <!-- Légende de la teinte : du jour sans activité au jour le plus économe. -->
  <div class="hm-legend" aria-hidden="true">
    <span>moins</span>
    {#each [0, 1, 2, 3, 4] as l (l)}<span class={["sw", `cell--${l}`]}></span>{/each}
    <span>plus</span>
  </div>
  </div>
  <dl class="hm-stats">
    <div><dt>Jours actifs</dt><dd>{model.activeDays} / {model.spanDays}</dd></div>
    <div>
      <dt>Meilleur jour</dt>
      <dd>{model.best ? formatSize(model.best.savedMb, 0) : "—"}{#if bestDate}<span class="hm-sub">{bestDate.getDate()} {MONTHS[bestDate.getMonth()]}</span>{/if}</dd>
    </div>
    <div><dt>Série max</dt><dd>{model.longestStreak} j</dd></div>
  </dl>
</div>

<style>
  /* Cases de 14 à 18 px selon la largeur du bloc (9rem : la colonne de chiffres). */
  .hm { container-type: inline-size; display: flex; align-items: flex-start; gap: var(--sp-6); }
  .grid {
    flex-shrink: 0;
    display: grid;
    --cell: clamp(14px, calc((100cqi - 9rem) / (var(--weeks) + 1) - 3px), 18px);
    grid-template-columns: 14px repeat(var(--weeks), var(--cell));
    grid-template-rows: 14px repeat(7, var(--cell));
    gap: 3px;
  }
  .lbl { color: var(--color-subtext2); font-size: var(--fs-2xs); line-height: 14px; white-space: nowrap; align-self: center; }
  .lbl--month { overflow: visible; }
  .cell {
    padding: 0; border: 0; border-radius: 3px; cursor: default;
    background: var(--color-track);
    transition: box-shadow calc(0.1s * var(--motion-scale, 1)) var(--ease);
  }
  .cell:hover { box-shadow: var(--sh-cell-hover); }
  .cell:focus-visible { outline: none; box-shadow: var(--sh-focus-ring); }
  .cell--1 { background: color-mix(in srgb, var(--color-accent-fill) 25%, var(--color-layer-2)); }
  .cell--2 { background: color-mix(in srgb, var(--color-accent-fill) 45%, var(--color-layer-2)); }
  .cell--3 { background: color-mix(in srgb, var(--color-accent-fill) 70%, var(--color-layer-2)); }
  .cell--4 { background: var(--color-accent-fill); }
  /* Jour choisi : anneau net, plus fort que le survol. */
  .cell--sel, .cell--sel:hover { box-shadow: var(--sh-cell-sel); }
  .hm-cal { flex-shrink: 0; display: flex; flex-direction: column; gap: var(--sp-3); }
  .hm-legend { display: flex; align-items: center; gap: 3px; padding-left: 17px; font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .hm-legend span:first-child { margin-right: var(--sp-2); }
  .hm-legend span:last-child { margin-left: var(--sp-2); }
  .sw { width: 10px; height: 10px; border-radius: 2px; }
  .sw.cell--0 { background: var(--color-track); }
  .hm-stats { display: flex; flex-direction: column; gap: var(--sp-5); margin: 0; min-width: 0; }
  dt { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  dd { margin: 0; font-size: var(--fs-md); font-weight: 600; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .hm-sub { font-weight: 400; }
  .hm-sub { margin-left: 6px; font-size: var(--fs-2xs); color: var(--color-subtext2); }
</style>
