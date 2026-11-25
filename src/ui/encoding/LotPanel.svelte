<!--
  LotPanel — panneau « Lot » posé au-dessus de la barre du bas, par-dessus la file (restée montée et visible au-dessus).
  Il remplace l'ancienne vue « Rendu » de la colonne centrale : la file et l'inspecteur ne sont plus masqués pendant un
  encodage. Ouvert par l'état du lot de la barre du bas (« 2/13 · 8 % »), par « Synthèse » une fois le lot terminé, ou
  au lancement si « Ouvrir au lancement » est actif (préférence de renderView).
    · en cours : fichier en cours, frise et tableau du lot (RenderView) + bilan en direct (RenderSummary) ;
    · lot terminé : verdict, tableau « Résultat » (RenderView) + « Et maintenant », qualité, export (RenderSummary).
  Fermer : chevron de l'en-tête, Échap, ou de nouveau l'état du lot dans la barre du bas. État d'affichage seul.
  Hauteur : poignée du bord haut (glisser, ↑ / ↓ au clavier, double-clic = hauteur par défaut), mémorisée (renderView).
  Réduit sous LOT_MIN_H, le panneau se ferme au relâchement (il pâlit pendant le glissement pour l'annoncer) ; il rouvre
  ensuite à sa dernière hauteur utile.
-->
<script lang="ts">
  import { ChevronDown } from "@lucide/svelte";
  import { Button, Select, Splitter, Switch } from "#components/base";
  import RenderView from "./RenderView.svelte";
  import RenderSummary from "./RenderSummary.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { endActionOptions, type EndActionId } from "#lib/stores/encoding/endActionModel";

  const isBilan = $derived(renderView.isBilan);
  const count = $derived(batchRun.timeline?.blocks.length ?? 0);
  // Nombre de fichiers seulement : les heures (début, fin) sont dans l'en-tête de la frise, juste dessous.
  const meta = $derived(`${count} fichier${count > 1 ? "s" : ""}`);

  // Action de fin de file (pendant le lot seulement) : appliquée tout de suite, suit aussi `/fin` sur Discord.
  const endOptions = $derived(endActionOptions(endAction.hibernateAvailable).map((o) => ({ value: o.id, label: o.label })));
  function setEnd(v: EndActionId) {
    endAction.set(v).catch((e) => notice.show(`Action de fin de lot non programmée : ${e}`));
  }

  // ── Hauteur (poignée du bord haut) ──
  /** Sous cette hauteur (px), relâcher la poignée ferme le panneau. */
  const LOT_MIN_H = 180;
  /** Hauteur gardée libre au-dessus du panneau (px) : la barre et une rangée de la file restent visibles. */
  const LOT_TOP_GAP = 120;
  let el = $state<HTMLElement | null>(null);
  let areaH = $state(800);
  $effect(() => {
    const parent = el?.parentElement;
    if (!parent) return;
    const ro = new ResizeObserver(() => { areaH = parent.clientHeight; });
    ro.observe(parent);
    return () => ro.disconnect();
  });
  const maxH = $derived(Math.max(LOT_MIN_H, areaH - LOT_TOP_GAP));
  const defaultH = $derived(Math.min(Math.round(areaH * 0.6), 640, maxH));
  /** Hauteur pendant le glissement (peut descendre sous LOT_MIN_H) ; `null` = celle mémorisée. */
  let dragH = $state<number | null>(null);
  const height = $derived(Math.min(dragH ?? renderView.height ?? defaultH, maxH));
  const closing = $derived(dragH !== null && dragH < LOT_MIN_H);
  function onResizeEnd(v: number) {
    dragH = null;
    if (v < LOT_MIN_H) renderView.show(false); // hauteur mémorisée inchangée : il rouvre à sa dernière taille utile
    else renderView.setHeight(v);
  }

  // Échap ferme le panneau, sauf si un champ, un menu ou une vraie modale possède déjà la touche.
  function onKey(e: KeyboardEvent) {
    if (e.key !== "Escape" || e.defaultPrevented || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
    if (isEditableTarget(e.target) || document.querySelector('[role="menu"], [aria-modal="true"]')) return;
    e.preventDefault();
    renderView.show(false);
  }
</script>

<svelte:window onkeydown={onKey} />

<section class="lot" class:lot--closing={closing} bind:this={el} style:height="{height}px" aria-label={isBilan ? "Bilan du lot" : "Lot en cours"}>
  <Splitter direction="vertical" invert min={0} max={maxH} label="Hauteur du panneau Lot (réduire au minimum pour le fermer)"
    bind:value={() => height, (v) => (dragH = v)} onend={onResizeEnd} ondblclick={() => { dragH = null; renderView.setHeight(null); }} />
  <header class="lot-head">
    <h2 class="lot-title">{isBilan ? "Bilan du lot" : "Lot en cours"}</h2>
    <span class="lot-meta">{meta}</span>
    <span class="lot-gap"></span>
    {#if !isBilan}
      <div class="lot-auto"><span>À la fin</span><Select size="sm" options={endOptions} value={endAction.action} onchange={setEnd} aria-label="Action à la fin du lot" /></div>
      <span class="lot-sep" aria-hidden="true"></span>
    {/if}
    <label class="lot-auto"><span>Ouvrir au lancement</span><Switch checked={renderView.autoOpen} onchange={(v) => renderView.setAutoOpen(v)} label="Ouvrir le panneau Lot au lancement d'un lot" /></label>
    <span class="lot-sep" aria-hidden="true"></span>
    <Button variant="ghost" size="sm" class="lot-close" title="Fermer le panneau (Échap)" aria-label="Fermer le panneau Lot" onclick={() => renderView.show(false)}>
      <ChevronDown class="ico" aria-hidden="true" />
    </Button>
  </header>
  <div class="lot-body">
    <RenderView />
    <RenderSummary />
  </div>
</section>

<style>
  /* Surface flottante (au-dessus de la file) : ombre autorisée, ancrée au bas de la zone de contenu. */
  .lot {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 3;
    transition: opacity calc(120ms * var(--motion-scale, 1)) ease-out;
    display: flex;
    flex-direction: column;
    background: var(--color-layer-0);

    box-shadow: var(--sh-dock);
  }
  /* Réduit sous le seuil de fermeture : le panneau pâlit, relâcher le ferme. */
  .lot--closing { opacity: 0.5; }
  .lot-head {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--sp-5);
    min-height: var(--bar-h);
    padding: 0 var(--sp-3) 0 var(--sp-5);
    background: var(--bar-bg);
    border-bottom: 1px solid var(--color-border);
  }
  .lot-title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  .lot-meta { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lot-gap { flex: 1 1 auto; }
  .lot-auto { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  .lot-sep { flex: none; width: 1px; height: var(--sp-6); background: var(--color-border); }
  .lot-head :global(.lot-close) { padding: var(--sp-2); min-width: 0; }
  .lot-body { flex: 1 1 0; min-height: 0; display: flex; }
</style>
