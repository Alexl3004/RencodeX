<!--
  PagedBox — contenu qui remplit la hauteur donnée SANS défiler : ce qui dépasse passe à la page suivante (colonnes CSS
  de la largeur de la boîte), avec « 1–5 sur 18 ‹ › » en bas, seulement s'il y a plusieurs pages.
  `items` : sélecteur des lignes à compter ; absent, le pied dit « Page 1 sur 2 ». Molette et focus clavier tournent la page.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";
  import { Button } from "#components/base";

  let { items, label = "", children }: { items?: string; /** Nom de la liste, pour les boutons. */ label?: string; children: Snippet } = $props();

  let view = $state<HTMLElement | null>(null);
  let page = $state(0);
  let pages = $state(1);
  let range = $state("");

  function measure() {
    const w = view?.clientWidth ?? 0;
    if (!view || w === 0) return;
    pages = Math.max(1, Math.round(view.scrollWidth / w));
    page = Math.min(Math.round(view.scrollLeft / w), pages - 1);
    const left = view.getBoundingClientRect().left;
    const all = items && pages > 1 ? [...view.querySelectorAll(items)] : [];
    const on = all.map((e) => Math.round((e.getBoundingClientRect().left - left) / w) === 0);
    const first = on.indexOf(true);
    range = first < 0 ? `Page ${page + 1} sur ${pages}` : `${first + 1}–${on.lastIndexOf(true) + 1} sur ${all.length}`;
  }
  function go(to: number) {
    if (view) view.scrollLeft = Math.max(0, Math.min(to, pages - 1)) * view.clientWidth;
  }
  /** Le focus clavier peut amener entre deux pages : on se recale sur la plus proche. */
  function onScroll() {
    if (!view) return;
    const at = Math.round(view.scrollLeft / view.clientWidth) * view.clientWidth;
    if (Math.abs(view.scrollLeft - at) > 1) view.scrollLeft = at;
    measure();
  }
  let turned = 0;
  function onWheel(e: WheelEvent) {
    if (pages < 2 || e.ctrlKey || Math.abs(e.deltaY) < 4 || e.timeStamp - turned < 220) return;
    turned = e.timeStamp;
    go(page + (e.deltaY > 0 ? 1 : -1));
  }

  $effect(() => {
    const el = view;
    if (!el) return;
    let frame = 0;
    const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const size = new ResizeObserver(() => { el.scrollLeft = page * el.clientWidth; later(); });
    const dom = new MutationObserver(later);
    size.observe(el);
    dom.observe(el, { childList: true, subtree: true, characterData: true });
    el.addEventListener("transitionend", later);
    el.addEventListener("animationend", later);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      dom.disconnect();
      el.removeEventListener("transitionend", later);
      el.removeEventListener("animationend", later);
    };
  });
</script>

<div class="pb">
  <div class="pb-room"><div class="pb-view" bind:this={view} onscroll={onScroll} onwheel={onWheel}>{@render children()}</div></div>
  {#if pages > 1}
    <div class="pb-foot">
      <span aria-live="polite">{range}</span>
      <Button variant="ghost" size="sm" class="pb-go" disabled={page === 0} aria-label="Page précédente{label ? ` : ${label}` : ''}" onclick={() => go(page - 1)}><ChevronLeft class="ico" aria-hidden="true" /></Button>
      <Button variant="ghost" size="sm" class="pb-go" disabled={page >= pages - 1} aria-label="Page suivante{label ? ` : ${label}` : ''}" onclick={() => go(page + 1)}><ChevronRight class="ico" aria-hidden="true" /></Button>
    </div>
  {/if}
</div>

<style>
  .pb { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .pb-room { position: relative; flex: 1 1 0; min-height: 0; }
  .pb-view { position: absolute; inset: 0; overflow: hidden; columns: 1; column-gap: 0; column-fill: auto; }
  /* Une ligne ne se coupe pas entre deux pages, un titre reste avec ce qui le suit. */
  .pb-view :global(:is([role="row"], [role="group"], .irow, .ts, .prow, .crow, .cact, .od-line, .vp, .vf, .va, .nm-b, dl, .df-row)) { break-inside: avoid; }
  .pb-view :global(:is(.chead, .vg, h2, h3)) { break-after: avoid; break-inside: avoid; }
  .pb-foot { flex: none; display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-4) var(--sp-2) var(--sp-6); border-top: 1px solid var(--color-border); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .pb-foot span { margin-right: auto; }
  .pb-foot :global(.btn.pb-go) { width: var(--ctl-h-sm); padding: 0; justify-content: center; }
</style>
