<!--
  LotPanel — panneau « Lot » posé au-dessus de la barre du bas, par-dessus la file (restée montée et visible au-dessus).
  Il remplace l'ancienne vue « Rendu » de la colonne centrale : la file et l'inspecteur ne sont plus masqués pendant un
  encodage. Ouvert par l'état du lot de la barre du bas (« 2/13 · 8 % »), par « Synthèse » une fois le lot terminé, ou
  au lancement si « Ouvrir au lancement » est actif (préférence de renderView).
    · en cours (maquette L1-16) : « Lot en cours » et « 2 sur 5 · 33 % · démarré à 01:42 · fin estimée à 02:30 »,
      tableau du lot (RenderView) + aperçu, bilan en direct et action de fin (RenderSummary) ;
    · lot terminé (maquette L1-17) : « Lot terminé » et « 5 sur 5 réussis · 47 min 08 s · terminé à 02:29 »,
      même tableau + bilan, « Et maintenant », export (RenderSummary).
  Fermer : chevron de l'en-tête, Échap, ou de nouveau l'état du lot dans la barre du bas. État d'affichage seul.
  Hauteur : poignée du bord haut (glisser, ↑ / ↓ au clavier, double-clic = hauteur par défaut), mémorisée (renderView).
  Réduit sous LOT_MIN_H, le panneau se ferme au relâchement (il pâlit pendant le glissement pour l'annoncer) ; il rouvre
  ensuite à sa dernière hauteur utile.
-->
<script lang="ts">
  import { ChevronDown } from "@lucide/svelte";
  import { Button, Splitter, Switch } from "#components/base";
  import RenderView from "./RenderView.svelte";
  import RenderSummary from "./RenderSummary.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { clock } from "#lib/encoding/batchTimeline";
  import { durText } from "#lib/encoding/renderModel";
  import { buildBatchSummary } from "#lib/stores/encoding/batchSummary";
  import { computeTotalPercent } from "#lib/stores/encoding/progressView";

  const isBilan = $derived(renderView.isBilan);
  const count = $derived(batchRun.timeline?.blocks.length ?? 0);
  const sv = $derived(isBilan && encoder.summary ? buildBatchSummary(encoder.summary) : null);
  const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

  /** Titre : « Lot en cours », « Lot terminé » ; « Lot interrompu » / « Lot annulé » si le lot a été arrêté. */
  const title = $derived.by(() => {
    if (!isBilan) return "Lot en cours";
    if (sv && sv.total > 0 && sv.cancelledCount === sv.total) return "Lot annulé";
    return sv && sv.cancelledCount > 0 ? "Lot interrompu" : "Lot terminé";
  });
  /** Ligne d'état de l'en-tête (maquettes L1-16 / L1-17). */
  const meta = $derived.by(() => {
    if (isBilan) {
      if (!sv) return plural(count, "fichier");
      const parts = [`${sv.okCount + sv.warningCount} sur ${sv.total} réussis`];
      if (sv.warningCount > 0) parts.push(`${sv.warningCount} à vérifier`);
      if (sv.errorCount > 0) parts.push(plural(sv.errorCount, "erreur"));
      if (sv.skippedCount > 0) parts.push(plural(sv.skippedCount, "ignoré"));
      if (sv.totalSecs > 0) parts.push(durText(sv.totalSecs));
      if (batchRun.endedAt !== null) parts.push(`terminé à ${clock(batchRun.endedAt)}`);
      return parts.join(" · ");
    }
    const p = encoder.progress;
    if (!p) return plural(count, "fichier");
    const parts = [`${encoder.paused ? "En pause · " : ""}${p.file_index + 1} sur ${p.file_total}`];
    if (p.file_total > 1) parts.push(`${Math.floor(Math.min(100, computeTotalPercent(p)))} %`);
    if (batchRun.startedAt !== null) parts.push(`démarré à ${clock(batchRun.startedAt)}`);
    const t = batchRun.timeline;
    if (t?.timed && t.endMs) parts.push(`fin estimée à ${clock(t.endMs)}`);
    return parts.join(" · ");
  });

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

<section class="lot" class:lot--closing={closing} bind:this={el} style:height="{height}px" aria-label={title}>
  <Splitter direction="vertical" invert min={0} max={maxH} label="Hauteur du panneau Lot (réduire au minimum pour le fermer)"
    bind:value={() => height, (v) => (dragH = v)} onend={onResizeEnd} ondblclick={() => { dragH = null; renderView.setHeight(null); }} />
  <header class="lot-head">
    <h2 class="lot-title">{title}</h2>
    <span class="lot-meta" title={meta}>{meta}</span>
    <span class="lot-gap"></span>
    <!-- L'action de fin de file est passée dans la colonne de droite (« Et maintenant », maquette L1-16). -->
    <label class="lot-auto"><span>Ouvrir au lancement</span><Switch checked={renderView.autoOpen} onchange={(v) => renderView.setAutoOpen(v)} label="Ouvrir le panneau Lot au lancement d'un lot" /></label>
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
  .lot-title { margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  .lot-meta { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lot-gap { flex: 1 1 auto; }
  .lot-auto { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  .lot-head :global(.lot-close) { padding: var(--sp-2); min-width: 0; }
  .lot-body { flex: 1 1 0; min-height: 0; display: flex; }
</style>
