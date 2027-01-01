<!--
  Tabs — liste d'onglets accessible (WAI-ARIA « tabs », activation automatique).

  Rôles : conteneur `tablist`, chaque onglet `tab` (aria-selected, aria-controls). Le PANNEAU
  (`role="tabpanel"`) est rendu par le parent, avec :
      id={panelDomId(idPrefix, activeId)}   aria-labelledby={tabDomId(idPrefix, activeId)}
  (helpers dans `#lib/ui/tabsModel`). Seul le panneau actif existe dans le DOM : les `aria-controls`
  des onglets inactifs pointent donc vers un id absent tant qu'ils ne sont pas actifs (usage courant).

  Clavier : ←/→ (avec retour aux extrémités), Home / End ; l'onglet atteint est activé et focalisé.
  Roving tabindex : `0` sur l'onglet actif seulement, `-1` sur les autres → Tab sort de la liste et
  entre dans le contenu. Onglet désactivé : `aria-disabled`, ignoré par le clavier et le clic.

  Affichage : Pivot Windows 11, texte seul. Largeur = celle du libellé ; l'onglet actif a le texte
  normal et un trait d'accent de 2 px arrondi dessous. Ce trait est UN seul élément (`.tab-ind`) qui glisse
  d'un onglet à l'autre (150 ms × --motion-scale, comme l'indicateur de NavigationView) : il montre d'où l'on
  vient. Premier placement et redimensionnement : sans animation. Mouvement réduit : il se place sans glisser. Même graisse partout : rien ne bouge au
  changement d'onglet. Si la liste dépasse la largeur (inspecteur étroit), elle défile horizontalement
  (barre masquée) et l'onglet actif est ramené dans la vue.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { nextEnabledTab, tabDomId, panelDomId, tabStopId } from "#lib/ui/tabsModel";

  interface TabItem {
    id: string;
    label: string;
    /** Compteur affiché après le libellé. */
    count?: number;
    disabled?: boolean;
    /** Infobulle (raccourci, ou raison pour laquelle l'onglet est indisponible). */
    title?: string;
  }

  interface Props {
    tabs: readonly TabItem[];
    activeId: string;
    onChange: (id: string) => void;
    /** Nom accessible de la liste d'onglets. */
    label: string;
    /** Préfixe des ids DOM (onglets et panneaux). Unique par instance. */
    idPrefix?: string;
    class?: string;
    /** Bandeau : même fond, même hauteur et même filet que l'en-tête d'un tableau (inspecteur). */
    band?: boolean;
  }

  const uid = $props.id();
  let {
    tabs, activeId, onChange, label, idPrefix = `tabs-${uid}`, class: cls = "", band = false,
  }: Props = $props();

  let listEl = $state<HTMLDivElement | null>(null);
  // Fondu aux bords : signale qu'il reste des onglets hors de vue (ex. « Configuration » coupé).
  let fadeStart = $state(false);
  let fadeEnd = $state(false);
  function updateFade() {
    if (!listEl) return;
    fadeStart = listEl.scrollLeft > 2;
    fadeEnd = listEl.scrollLeft + listEl.clientWidth < listEl.scrollWidth - 2;
  }
  $effect(() => {
    if (!listEl) return;
    tabs;
    updateFade();
    const ro = new ResizeObserver(() => { updateFade(); placeIndicator(false); });
    ro.observe(listEl);
    return () => ro.disconnect();
  });
  let stopId = $derived(tabStopId(tabs, activeId));

  // ── Indicateur glissant ────────────────────────────────────────────────
  // Position et largeur = celles du libellé de l'onglet actif (même emprise que l'ancien trait sous l'onglet),
  // relues dans le DOM. `slide` n'est vrai que pour un CHANGEMENT d'onglet : le premier placement et les
  // redimensionnements (largeur de l'inspecteur, zoom, libellés) se font sur place.
  let ind = $state<{ x: number; w: number } | null>(null);
  let slide = $state(false);
  let placedId: string | null = null;
  function placeIndicator(animate: boolean) {
    const tab = listEl?.querySelector<HTMLElement>(`[id="${tabDomId(idPrefix, activeId)}"]`);
    const lbl = tab?.querySelector<HTMLElement>(".tab-label");
    if (!tab || !lbl) { ind = null; placedId = null; return; }
    slide = animate && placedId !== null && placedId !== activeId;
    ind = { x: tab.offsetLeft + lbl.offsetLeft, w: lbl.offsetWidth };
    placedId = activeId;
  }
  $effect(() => {
    activeId; tabs;
    if (!listEl) return;
    void tick().then(() => placeIndicator(true));
  });

  // L'onglet actif reste visible quand la liste défile (clic, flèches, Ctrl+Tab de l'inspecteur).
  $effect(() => {
    activeId;
    listEl?.querySelector<HTMLElement>(`[id="${tabDomId(idPrefix, activeId)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  // Molette verticale → défilement horizontal (souris sans molette latérale).
  function onWheel(e: WheelEvent) {
    if (listEl && listEl.scrollWidth > listEl.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) listEl.scrollLeft += e.deltaY;
  }

  function select(t: TabItem) {
    if (t.disabled) return;
    if (t.id !== activeId) onChange(t.id);
  }

  async function onKeydown(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>("[role=tab]");
    if (!target) return;
    const from = tabs.find((t) => tabDomId(idPrefix, t.id) === target.id);
    if (!from) return;
    const next = nextEnabledTab(tabs, from.id, e.key);
    if (next === null) return;
    e.preventDefault();
    if (next !== activeId) onChange(next);
    await tick();
    listEl?.querySelector<HTMLElement>(`[id="${tabDomId(idPrefix, next)}"]`)?.focus();
  }
</script>

<div
  bind:this={listEl}
  class={["tabs", band && "tabs--band", fadeStart && "tabs--fade-start", fadeEnd && "tabs--fade-end", cls]}
  role="tablist"
  aria-label={label}
  aria-orientation="horizontal"
  tabindex="-1"
  onkeydown={onKeydown}
  onwheel={onWheel}
  onscroll={updateFade}
>
  {#each tabs as t (t.id)}
    {@const active = t.id === activeId}
    <!-- style-allow : primitive d'onglet (rôle tab, roving tabindex), non couverte par Button --><button
      type="button"
      id={tabDomId(idPrefix, t.id)}
      class="tab"
      class:tab--on={active}
      class:tab--off={t.disabled}
      role="tab"
      aria-selected={active}
      aria-controls={panelDomId(idPrefix, t.id)}
      aria-disabled={t.disabled ? true : undefined}
      title={t.title}
      tabindex={t.id === stopId ? 0 : -1}
      onclick={() => select(t)}
    >
      <span class="tab-label">{t.label}{#if t.count !== undefined}<span class="tab-count">{t.count}</span>{/if}</span>
    </button>
  {/each}
  {#if ind}
    <span class="tab-ind" class:tab-ind--slide={slide} style:width="{ind.w}px" style:transform="translateX({ind.x}px)" aria-hidden="true"></span>
  {/if}
</div>

<style>
  /* Plan unique : pas de fond propre, un filet de 1 px sous la liste. Défilement horizontal sans barre. */
  .tabs {
    position: relative;  /* repère de l'indicateur glissant (défile avec les onglets) */
    display: flex;
    align-items: stretch;
    gap: 0;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    border-bottom: 1px solid var(--color-border);
  }
  .tabs::-webkit-scrollbar { display: none; }
  .tabs--fade-end   { mask-image: linear-gradient(to right, black calc(100% - 28px), transparent); }
  .tabs--fade-start { mask-image: linear-gradient(to right, transparent, black 28px); }
  .tabs--fade-start.tabs--fade-end { mask-image: linear-gradient(to right, transparent, black 28px, black calc(100% - 28px), transparent); }
  /* Pivot : 32 px de haut, texte seul, largeur du libellé. Trait d'accent de 2 px arrondi sous l'onglet actif. */
  .tab {
    position: relative;
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    height: 32px;
    padding: 0 var(--sp-4);
    font-family: inherit;
    font-size: var(--fs-sm);
    font-weight: 400;
    line-height: 1;
    white-space: nowrap;
    color: var(--color-subtext);
    background: transparent;
    border: 0;
    border-radius: 0;
  }
  .tab:hover { color: var(--color-text); }
  .tab-label { display: inline-flex; align-items: center; gap: var(--sp-3); }
  .tab-count {
    min-width: var(--sp-6); padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-full); box-sizing: border-box;
    background: var(--color-layer-3); font-size: var(--fs-xs); line-height: 1.2; text-align: center; font-variant-numeric: tabular-nums;
  }
  /* Appui : le libellé s'atténue (Pivot WinUI) ; le trait de l'onglet actif ne bouge pas. */
  .tab:active:not(.tab--off) { color: var(--color-subtext); }
  /* Variante bandeau : mêmes fond / hauteur / filet que l'en-tête du tableau, onglets alignés à gauche (Pivot Windows 11). */
  .tabs--band {
    padding: 0;
    background: var(--head-bg);
    border-bottom: 0;
    box-shadow: var(--sh-head);
  }
  .tabs--band .tab { height: var(--head-h); font-weight: 500; }
  .tab--on,
  .tab--on:hover { color: var(--color-text); }
  /* Trait d'accent de l'onglet actif : un seul élément, déplacé par transform (pas de reflow). */
  .tab-ind {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 2px;
    border-radius: var(--radius-full);
    background: var(--color-accent);
    pointer-events: none;
  }
  .tab-ind--slide {
    transition:
      transform calc(0.15s * var(--motion-scale, 1)) var(--ease),
      width calc(0.15s * var(--motion-scale, 1)) var(--ease);
  }
  /* Mouvement réduit (réglage de l'app) : le trait se place sans glisser. Le réglage Windows est déjà couvert par
     la règle globale prefers-reduced-motion d'app.css. */
  :global(html[data-motion="reduced"]) .tab-ind--slide { transition: none; }
  .tab--off,
  .tab--off:hover {
    color: var(--color-text-disabled);
  }
</style>
