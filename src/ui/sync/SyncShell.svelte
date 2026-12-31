<!--
  SyncShell — cadre du Studio, affiché EN PLACE dans la zone centrale (l'inspecteur est masqué pendant le Studio,
  voir +page) ; aussi celui du lecteur agrandi (`overlay` : barre posée sur l'image, effacée avec ses commandes).
    Barre de tête (hauteur des barres) : « ← File d'attente », « Studio », fichier, actions à droite (Annuler, Appliquer…).
    « ? » : aide-mémoire des raccourcis de la vue (`help`), dans un volet.
    Corps : la vue elle-même (`children`).
  Retour à la file : bouton, ou Échap depuis le calage hors champ de saisie / menu / volet / modale (session conservée).
  `class` est posé sur la racine (Studio : « studio-frame ») : les outils s'en servent pour limiter leurs raccourcis.
-->
<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import { ArrowLeft, ChevronLeft, ChevronRight, Keyboard } from "@lucide/svelte";
  import { Button, Flyout } from "#components/base";
  import type { ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import SyncShortcuts from "./SyncShortcuts.svelte";
  import "#components/player/onImage.css";
  import { isEditableTarget, viewKeyTarget } from "#lib/ui/focusZones";
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { studioTabOf } from "#lib/sync/studioModel";
  import { displayOrder } from "#lib/stores/app/displayOrder.svelte";
  import { seriesNav, type SeriesNeighbour } from "#lib/sync/seriesNav";

  let { title, file, trackKey = null, trackLabel = "", icon: Icon, class: cls = "", onclose, onback, ongoto, overlay = false, fill = false, children, help = [], extraHelp, before, actions }: {
    title: string;
    file: AppFile;
    /** Piste calée (clé de `syncEntries`) : surlignée dans la liste des pistes ; `null` = libellé fixe (`trackLabel`). */
    trackKey?: string | null;
    trackLabel?: string;
    icon?: Component<any>;
    class?: string;
    /** Retour à la file (session conservée). */
    onclose: () => void;
    /** Échap : d'abord ce retour (ex. désélection dans le Studio) ; `true` s'il a agi, sinon retour à la file. */
    onback?: () => boolean;
    /** Avant de passer à un autre fichier (`path`) : la vue peut transmettre son état. */
    ongoto?: (path: string) => void;
    /** Barre de tête posée sur l'image (lecteur agrandi). */
    overlay?: boolean;
    /** Couvre toute la fenêtre (plein écran). */
    fill?: boolean;
    /** Scène : visionneuse, lecture, frise. */
    children: Snippet;
    /** Raccourcis montrés par « ? » (ceux qui ont un sens dans la vue). */
    help?: readonly ShortcutId[];
    /** Touches propres à la vue, au-dessus d'eux. */
    extraHelp?: Snippet;
    /** Commandes avant l'aide des raccourcis (annuler, rétablir). */
    before?: Snippet;
    /** Actions de la barre de tête (à droite). */
    actions?: Snippet;
  } = $props();

  let rootEl = $state<HTMLElement | null>(null);

  // ── Studio (onglet = outil de la demande, pour la navigation de série) ──
  const req = $derived(syncView.current && syncView.current.path === file.path ? syncView.current : null);
  const tab = $derived(req ? studioTabOf(req) : null);
  // ── Série : fichier précédent / suivant de la file (ordre affiché), même onglet et piste équivalente ──
  const navigable = $derived(!!req && (!!tab || (req.kind === "player" && !req.sample)));
  const nav = $derived(req && navigable ? seriesNav(encoder.files, displayOrder.paths, req) : null);
  const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
  const navTitle = (n: SeriesNeighbour | null, dir: string) =>
    !n ? `Aucun fichier ${dir} prêt dans la file`
      : n.request ? `Fichier ${dir} : ${baseName(n.file.path)}`
      : `Fichier ${dir} sans piste équivalente (même type, même langue) : ${baseName(n.file.path)}`;
  function goTo(n: SeriesNeighbour | null) {
    if (!n?.request) return;
    ongoto?.(n.file.path);
    syncView.open(n.request);
  }

  // Volet ouvert au moment de l'appui : Échap le ferme (avant d'arriver ici), et rien d'autre.
  let overFlyout = false;
  function onKeyFirst() {
    overFlyout = document.querySelector('[data-surface="flyout"][data-state="open"]') !== null;
  }
  function onKey(e: KeyboardEvent) {
    if (overFlyout || e.key !== "Escape" || e.defaultPrevented || isEditableTarget(e.target)) return;
    if ((e.target as Element | null)?.closest?.('[data-surface="flyout"]')) return;
    // Focus dans la vue, ou resté sur la liste / l'inspecteur : Échap ramène à la file (sauf menu, fenêtre… ouverts).
    if (!viewKeyTarget(e.target, rootEl).owns) return;
    e.preventDefault();
    if (onback?.()) return;
    onclose();
  }

  // Focus sur la vue à l'ouverture (pas sur un bouton : Espace y cliquerait) : les raccourcis répondent sans clic préalable.
  $effect(() => { rootEl?.focus({ preventScroll: true }); });
</script>

<svelte:window onkeydowncapture={onKeyFirst} onkeydown={onKey} />

<section class="sv {cls}" class:sv--overlay={overlay} class:sv--fill={fill} aria-label="{tab ? `Studio, ${title}` : title} — {file.filename}" tabindex="-1" bind:this={rootEl}>
  <header class="sv-head" class:on-image={overlay}>
    <Button variant="ghost" size="sm" class="sv-back" title="Revenir à la file d'attente (Échap) ; le travail en cours est conservé" onclick={onclose}>
      <ArrowLeft class="ico" aria-hidden="true" /><span>File d'attente</span>
    </Button>
    <span class="sv-sep" aria-hidden="true"></span>
    <h1 class="sv-title">{tab ? "Studio" : title}</h1>
    <span class="sv-file" title={file.filename}>{file.filename}</span>
    {#if nav && nav.total > 1}
      <div class="sv-nav" role="group" aria-label="Fichiers de la file">
        <Button variant="ghost" size="sm" class="sv-nav-btn" aria-label="Fichier précédent" title={navTitle(nav.prev, "précédent")} disabled={!nav.prev?.request} onclick={() => goTo(nav.prev)}>
          <ChevronLeft class="ico" aria-hidden="true" />
        </Button>
        <span class="sv-nav-pos">{nav.index} / {nav.total}</span>
        <Button variant="ghost" size="sm" class="sv-nav-btn" aria-label="Fichier suivant" title={navTitle(nav.next, "suivant")} disabled={!nav.next?.request} onclick={() => goTo(nav.next)}>
          <ChevronRight class="ico" aria-hidden="true" />
        </Button>
      </div>
    {/if}
    {#if !tab && trackLabel}
      <span class="sv-track-label" title={trackLabel}>{trackLabel}</span>
    {/if}
    <span class="sv-gap"></span>
    {@render before?.()}
    {#if help.length > 0}
      <Flyout label="Raccourcis" variant="ghost" placement="bottom-end" width={300}>
        {#snippet trigger()}<Keyboard class="ico" aria-hidden="true" /><span class="sv-help-q" aria-hidden="true">?</span>{/snippet}
        {@render extraHelp?.()}
        <SyncShortcuts ids={help} />
      </Flyout>
    {/if}
    {#if actions}<div class="sv-actions">{@render actions()}</div>{/if}
  </header>
  <div class="sv-body">
    <div class="sv-stage">{@render children()}</div>
  </div>
</section>

<style>
  .sv { outline: none; container: sync / inline-size; flex: 1 1 0; min-height: 0; min-width: 0; display: flex; flex-direction: column; background: var(--color-layer-0); }
  .sv-head {
    flex: none; display: flex; align-items: center; gap: var(--sp-4); min-width: 0;
    height: var(--bar-h); padding: 0 var(--sp-5) 0 var(--sp-4);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .sv-head :global(.btn.sv-back) { flex: none; gap: var(--sp-2); font-weight: 400; color: var(--color-subtext); }
  .sv-head :global(.btn.sv-back:hover) { color: var(--color-text); }
  .sv-sep { flex: none; width: 1px; height: var(--sp-6); background: var(--color-border); }
  .sv-head :global(.sv-icon) { flex: none; color: var(--color-subtext); }
  .sv-title { flex: none; margin: 0 var(--sp-2) 0 var(--sp-3); font-family: var(--font-display); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .sv-file { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .sv-track-label { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-text); }
  .sv-nav { flex: none; display: flex; align-items: center; gap: var(--sp-1); }
  .sv-nav :global(.btn.sv-nav-btn) { width: var(--ctl-h-sm); padding: 0; justify-content: center; }
  .sv-nav-pos { min-width: 3.5em; text-align: center; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .sv-gap { flex: 1 1 0; }
  .sv-actions { flex: none; display: flex; align-items: center; gap: var(--sp-3); }

  /* Sur l'image : même voile que les commandes du bas ; les deux s'effacent ensemble pendant la lecture. */
  .sv--overlay { position: relative; background: var(--color-viewer); }
  .sv--fill { position: fixed; inset: 0; z-index: 55; }
  .sv--overlay .sv-head {
    position: absolute; top: 0; left: 0; right: 0; z-index: 4; align-items: flex-start; height: calc(var(--bar-h) + var(--sp-7));
    padding: var(--sp-3) var(--sp-5) 0; border-bottom: 0; background: var(--player-head);
    transition: opacity calc(200ms * var(--motion-scale, 1)); pointer-events: none;
  }
  .sv--overlay .sv-head > :global(*) { min-height: var(--ctl-h-sm); pointer-events: auto; }
  .sv--overlay .sv-head :is(.sv-title, .sv-file, .sv-nav-pos) { line-height: var(--ctl-h-sm); }
  .sv--overlay .sv-sep { min-height: 0; margin-top: var(--sp-2); }
  .sv--overlay:has(:global(.mp[data-idle])) .sv-head { opacity: 0; }
  .sv--overlay:has(:global(.mp[data-idle])) .sv-head > :global(*) { pointer-events: none; }

  .sv-body { flex: 1 1 0; min-height: 0; display: flex; }
  .sv-stage { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .sv-help-q { font-size: var(--fs-xs); font-weight: 600; }
  @container sync (max-width: 760px) { .sv-file { display: none; } }
</style>
