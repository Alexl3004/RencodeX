<!--
  SyncShell — cadre du Studio, affiché EN PLACE dans la zone centrale (l'inspecteur est masqué pendant le Studio,
  voir +page) ; aussi celui du lecteur agrandi (sans colonne de travail).
    Barre de tête (hauteur des barres) : « ← File d'attente », « Studio », fichier, actions à droite (Annuler, Appliquer…).
    « ? » : aide-mémoire des raccourcis de la vue (`help`), dans un volet.
    Corps : scène (visionneuse, barre de calage, frise) à gauche, colonne de travail à droite :
      · Studio en un seul écran (StudioFrame) : en tête, le nom de l'outil affiché et « Ajouter » ; on change d'outil en
        cliquant le nom d'une rangée de la frise (Audio · Sous-titres · Chapitres · Coupes), qui ouvre le dernier calage
        de cet outil, sinon sa première piste ; le brouillon de chaque piste est gardé (sessions) ;
      · pistes de l'onglet (Audio, Sous-titres) : passer d'une piste à l'autre sans ressortir ; Ajouter : le libellé
        du sous-titre en aperçu (`trackLabel`) ;
      · puis `side` (liste des répliques, outils audio, recherche).
    Sous 760 px de large, la colonne passe sous la scène.
  Retour à la file : bouton, ou Échap depuis le calage hors champ de saisie / menu / volet / modale (session conservée).
  `class` est posé sur la racine : les vues s'en servent pour limiter leurs raccourcis au calage affiché.
-->
<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import { ArrowLeft, ChevronLeft, ChevronRight, Keyboard, Plus } from "@lucide/svelte";
  import { Button, Flyout } from "#components/base";
  import type { ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import SyncShortcuts from "./SyncShortcuts.svelte";
  import { isEditableTarget, viewKeyTarget } from "#lib/ui/focusZones";
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { langName } from "#lib/stores/naming";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { shortDelay, syncEntries } from "#lib/inspector/syncEntries";
  import { requestForTab, studioTabOf, tabEntries, type StudioTab } from "#lib/sync/studioModel";
  import { displayOrder } from "#lib/stores/app/displayOrder.svelte";
  import { seriesNav, type SeriesNeighbour } from "#lib/sync/seriesNav";

  let { title, file, trackKey = null, trackLabel = "", icon: Icon, class: cls = "", onclose, children, side, help = [], actions }: {
    title: string;
    file: AppFile;
    /** Piste calée (clé de `syncEntries`) : surlignée dans la liste des pistes ; `null` = libellé fixe (`trackLabel`). */
    trackKey?: string | null;
    trackLabel?: string;
    icon?: Component<any>;
    class?: string;
    /** Retour à la file (session conservée). */
    onclose: () => void;
    /** Scène : visionneuse, lecture, frise. */
    children: Snippet;
    /** Colonne de travail à droite (liste des répliques, outils audio) ; absente = scène seule (lecteur agrandi). */
    side?: Snippet;
    /** Raccourcis montrés par « ? » (ceux qui ont un sens dans la vue). */
    help?: readonly ShortcutId[];
    /** Actions de la barre de tête (à droite). */
    actions?: Snippet;
  } = $props();

  let rootEl = $state<HTMLElement | null>(null);

  // ── Studio : onglets et pistes de l'onglet ──
  const req = $derived(syncView.current && syncView.current.path === file.path ? syncView.current : null);
  const tab = $derived(req ? studioTabOf(req) : null);
  const entries = $derived(tab ? syncEntries(file, encoder.trackEdits[file.path], langName) : []);
  const tracks = $derived(tab ? tabEntries(entries, tab) : []);
  /** Outil affiché, nommé en tête de colonne (on change d'outil par le nom des rangées de la frise, ou « Ajouter »). */
  const TOOL_LABEL: Record<StudioTab, string> = { audio: "Audio", subtitle: "Sous-titres", chapters: "Chapitres", cut: "Couper", add: "Ajouter des pistes" };

  function pickTab(t: StudioTab) {
    if (t === tab) return;
    const r = requestForTab(file.path, t, entries, syncView.lastFor(file.path, t));
    if (r) syncView.open(r);
  }
  function pickTrack(key: string) {
    const e = entries.find((x) => x.key === key);
    if (e && key !== trackKey) syncView.open(e.request);
  }

  // ── Série : fichier précédent / suivant de la file (ordre affiché), même onglet et piste équivalente ──
  const nav = $derived(req && tab ? seriesNav(encoder.files, displayOrder.paths, req) : null);
  const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
  const navTitle = (n: SeriesNeighbour | null, dir: string) =>
    !n ? `Aucun fichier ${dir} prêt dans la file`
      : n.request ? `Fichier ${dir} : ${baseName(n.file.path)}`
      : `Fichier ${dir} sans piste équivalente (même type, même langue) : ${baseName(n.file.path)}`;
  function goTo(n: SeriesNeighbour | null) {
    if (n?.request) syncView.open(n.request);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key !== "Escape" || e.defaultPrevented || isEditableTarget(e.target)) return;
    if ((e.target as Element | null)?.closest?.('[data-surface="flyout"]')) return;
    // Focus dans la vue, ou resté sur la liste / l'inspecteur : Échap ramène à la file (sauf menu, fenêtre… ouverts).
    if (!viewKeyTarget(e.target, rootEl).owns) return;
    e.preventDefault();
    onclose();
  }

  // Focus sur la vue à l'ouverture (pas sur un bouton : Espace y cliquerait) : les raccourcis répondent sans clic préalable.
  $effect(() => { rootEl?.focus({ preventScroll: true }); });
</script>

<svelte:window onkeydown={onKey} />

<section class="sv {cls}" aria-label="{tab ? `Studio, ${title}` : title} — {file.filename}" tabindex="-1" bind:this={rootEl}>
  <header class="sv-head">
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
    {#if help.length > 0}
      <Flyout label="Raccourcis du calage" variant="ghost" placement="bottom-end" width={300}>
        {#snippet trigger()}<Keyboard class="ico" aria-hidden="true" /><span class="sv-help-q" aria-hidden="true">?</span>{/snippet}
        <SyncShortcuts ids={help} />
      </Flyout>
    {/if}
    {#if actions}<div class="sv-actions">{@render actions()}</div>{/if}
  </header>
  <div class="sv-body">
    <div class="sv-stage">{@render children()}</div>
    {#if tab}
      <aside class="sv-side" aria-label="Outils du Studio">
        <div class="sv-tool">
          <h2 class="sv-tool-t">{TOOL_LABEL[tab]}</h2>
          {#if tab !== "add"}
            <Button size="sm" variant="ghost" title="Ajouter une piste audio ou un sous-titre (OpenSubtitles, fichier local)" onclick={() => pickTab("add")}><Plus class="ico" aria-hidden="true" />Ajouter</Button>
          {/if}
        </div>
        <div class="sv-panel">
          {#if tracks.length > 0}
            <div class="sv-tracks" role="group" aria-label={tab === "audio" ? "Pistes audio" : "Sous-titres"}>
              {#each tracks as e (e.key)}
                <Button variant="ghost" class={e.key === trackKey ? "sv-trk sv-trk--on" : "sv-trk"} aria-current={e.key === trackKey ? "true" : undefined} title={e.label} onclick={() => pickTrack(e.key)}>
                  <span class="sv-trk-l">{e.label}</span>
                  {#if e.delayMs !== 0}<span class="sv-trk-d">{shortDelay(e.delayMs)}</span>{/if}
                </Button>
              {/each}
            </div>
          {:else if trackLabel}
            <p class="sv-preview" title={trackLabel}><span class="sv-preview-k">Aperçu</span> {trackLabel}</p>
          {/if}
          {#if side}{@render side()}{/if}
        </div>
      </aside>
    {:else if side}
      <aside class="sv-side" aria-label="Répliques et outils du calage">{@render side()}</aside>
    {/if}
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

  .sv-body { flex: 1 1 0; min-height: 0; display: flex; }
  .sv-stage { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .sv-help-q { font-size: var(--fs-xs); font-weight: 600; }
  .sv-side {
    flex: none; width: 420px; min-height: 0; display: flex; flex-direction: column; overflow-y: auto;
    background: var(--color-layer-1); border-left: 1px solid var(--color-border);
  }
  /* Studio : nom de l'outil et « Ajouter » en haut, puis le panneau (pistes, puis le contenu de l'outil). */
  .sv-tool { flex: none; display: flex; align-items: center; gap: var(--sp-4); height: var(--bar-h); padding: 0 var(--sp-4) 0 var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .sv-tool-t { flex: 1 1 auto; margin: 0; font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }
  .sv-panel { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
  /* Pistes : liste dans un groupe (couche 2), piste ouverte marquée d'un trait d'accent (maquette L3-06). */
  .sv-tracks { flex: none; display: flex; flex-direction: column; margin: var(--sp-4) var(--sp-4) 0; padding-bottom: var(--sp-4); border-bottom: 1px solid var(--color-border); }
  .sv-tracks :global(.btn.sv-trk) {
    display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4); width: 100%;
    height: var(--ctl-h-md); min-height: 0; padding: 0 var(--sp-5); border: 0; border-radius: 0;
    border-bottom: 1px solid var(--row-line); font-weight: 400; text-align: left;
  }
  .sv-tracks :global(.btn.sv-trk:last-child) { border-bottom: 0; }
  .sv-tracks :global(.btn.sv-trk) { border-radius: var(--r-ctl); border-bottom: 0; }
  .sv-tracks :global(.btn.sv-trk--on) { background: var(--color-layer-2); box-shadow: var(--sh-row-bar); }
  .sv-tracks :global(.btn.sv-trk--on .sv-trk-l) { font-weight: 600; }
  .sv-trk-l { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-text); }
  .sv-trk-d { flex: none; font-size: var(--fs-xs); color: var(--color-warning); font-variant-numeric: tabular-nums; }
  .sv-preview { flex: none; margin: 0; padding: var(--sp-3) var(--sp-5); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-text); border-bottom: 1px solid var(--color-border); }
  .sv-preview-k { color: var(--color-subtext); }

  /* Colonne étroite : la colonne passe sous la scène, l'ensemble défile. */
  @container sync (max-width: 760px) {
    .sv-body { flex-direction: column; overflow-y: auto; }
    .sv-stage { flex: none; min-height: 420px; }
    .sv-side { width: auto; height: 480px; flex: none; border-left: 0; border-top: 1px solid var(--color-border); }
    .sv-file { display: none; }
  }
</style>
