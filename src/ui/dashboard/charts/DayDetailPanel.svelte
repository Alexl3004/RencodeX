<!-- DayDetailPanel.svelte — détail du jour choisi dans le calendrier d'activité : un VOLET FLOTTANT ancré à la case cliquée
  (rien ne bouge dans la page). Tous les fichiers du jour sont listés ; au-delà de la hauteur du volet, la liste défile.
  Fermeture : Échap, clic en dehors, défilement ou redimensionnement de la fenêtre, bouton ✕ (ou reclic sur la case, géré
  par le calendrier). `data-surface="flyout"` : Échap ferme le volet, pas la section (voir ShortcutManager). -->
<script lang="ts">
  import { X } from "@lucide/svelte";
  import { Button } from "#components/base";
  import type { DayDetail } from "#lib/stores/app/dashboardModel";
  import { formatSize, frNum } from "#lib/utils";

  let { detail, anchor, onclose }: {
    detail: DayDetail | null;
    /** Case cliquée (position à l'écran) : le volet s'ouvre à côté. */
    anchor: DOMRect | null;
    onclose?: () => void;
  } = $props();

  const GAP = 8;
  const MARGIN = 12;
  let panel = $state<HTMLElement | null>(null);
  let ph = $state(0);
  let pw = $state(0);

  const title = $derived(
    detail ? new Date(`${detail.date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "",
  );

  /** À droite de la case si la place le permet, sinon à gauche ; toujours dans la fenêtre. */
  const pos = $derived.by(() => {
    if (!anchor) return { left: 0, top: 0 };
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const right = anchor.right + GAP;
    const left = right + pw + MARGIN <= vw ? right : Math.max(MARGIN, anchor.left - GAP - pw);
    const top = Math.max(MARGIN, Math.min(anchor.top - MARGIN, vh - ph - MARGIN));
    return { left, top };
  });

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape" && detail) { e.preventDefault(); onclose?.(); }
  }
  /** Clic en dehors du volet : fermé. Un clic sur une case du calendrier ou sur la courbe cumulée leur est laissé (changer de jour). */
  function onPointer(e: PointerEvent) {
    const t = e.target as Element | null;
    if (!detail || !t || panel?.contains(t) || t.closest?.(".hm .cell, .cc-hit")) return;
    onclose?.();
  }
  /** La position est figée à l'ouverture : un défilement ou un redimensionnement ferme le volet. */
  function onMove(e: Event) {
    if (detail && !(e.target instanceof Node && panel?.contains(e.target))) onclose?.();
  }
</script>

<svelte:window onkeydowncapture={onKey} onpointerdown={onPointer} onresize={onMove} onscrollcapture={onMove} />

{#if detail && anchor}
  <div
    class="dd"
    role="dialog"
    aria-label="Détail du {title}"
    data-surface="flyout"
    data-state="open"
    bind:this={panel}
    bind:clientHeight={ph}
    bind:clientWidth={pw}
    style:left="{pos.left}px"
    style:top="{pos.top}px"
  >
    <div class="dd-head">
      <b>{title}</b>
      <Button variant="ghost" size="sm" class="dd-x" aria-label="Fermer le détail du jour" title="Fermer" onclick={() => onclose?.()}><X class="ico-sm" aria-hidden="true" /></Button>
    </div>
    {#if detail.files.length === 0 && detail.copyCount === 0}
      <p class="dd-empty">Aucune activité ce jour-là.</p>
    {:else}
      <dl class="dd-kpis">
        <div><dt>Économisés ce jour</dt><dd>{formatSize(detail.savedMb)}</dd></div>
        <div><dt>Cumul à cette date</dt><dd>{detail.cumulativeGb === null ? "—" : `${frNum(detail.cumulativeGb, detail.cumulativeGb >= 100 ? 0 : 1)} Go`}</dd></div>
        <div><dt>Fichiers</dt><dd>{detail.files.length}{#if detail.copyCount > 0}<span class="dd-sub"> + {detail.copyCount} copié{detail.copyCount > 1 ? "s" : ""}</span>{/if}</dd></div>
      </dl>
      {#if detail.files.length}
        <ul class="dd-list" aria-label="Fichiers encodés ce jour">
          {#each detail.files as f, i (f.name + i)}
            <li title={f.name}>
              <span class="dd-name">{f.name}</span>
              <span class="dd-num">{formatSize(f.savedMb)}</span>
              <span class="dd-pct">−{frNum(f.ratioPct, 0)} %</span>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  </div>
{/if}

<style>
  /* Surface flottante (couche 3 + ombre de popover) : posée au-dessus de la page, ne la pousse pas. */
  .dd {
    position: fixed; z-index: var(--z-ctx);
    width: min(400px, calc(100vw - 24px)); max-height: min(70vh, 560px); box-sizing: border-box;
    display: flex; flex-direction: column; gap: var(--sp-4);
    padding: var(--sp-4) var(--sp-5); border: 1px solid var(--color-border); border-radius: var(--r-card);
    background: var(--color-layer-3); box-shadow: var(--sh-popover);
  }
  .dd-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); }
  .dd-head b { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .dd-head b::first-letter { text-transform: uppercase; }
  .dd-head :global(.dd-x) { padding: var(--sp-2); min-width: 0; color: var(--color-subtext); }
  .dd-head :global(.dd-x:hover:not(:disabled)) { color: var(--color-text); }
  .dd-kpis { flex: none; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-4); margin: 0; }
  .dd-kpis dt { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .dd-kpis dd { margin: 0; font-size: var(--fs-md); font-weight: 600; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .dd-sub { font-weight: 400; font-size: var(--fs-2xs); color: var(--color-subtext2); }
  /* La liste seule défile : l'en-tête et les chiffres restent visibles. */
  .dd-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--color-border); }
  .dd-list li { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: var(--sp-5); align-items: baseline; padding: var(--sp-2) 0; border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); }
  .dd-list li:last-child { border-bottom: 0; }
  .dd-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .dd-num, .dd-pct { font-variant-numeric: tabular-nums; color: var(--color-subtext); white-space: nowrap; }
  .dd-empty { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
