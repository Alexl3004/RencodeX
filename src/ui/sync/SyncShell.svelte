<!--
  SyncShell — cadre du calage affiché EN PLACE dans la colonne centrale (direction Studio) ; l'inspecteur reste visible.
    Barre de tête (hauteur des barres) : « ← File d'attente », titre, fichier, sélecteur de piste (passer d'une piste à
    l'autre sans ressortir : le brouillon de chaque piste est gardé), actions à droite (Annuler, Appliquer…).
    « ? » : aide-mémoire des raccourcis de la vue (`help`), dans un volet.
    Corps : scène (visionneuse, barre de calage, frise) à gauche, colonne de travail à droite (`side` : liste des
    répliques, ou outils audio) ; sous 760 px de large, la colonne passe sous la scène.
  Retour à la file : bouton, ou Échap depuis le calage hors champ de saisie / menu / volet / modale (session conservée).
  `class` est posé sur la racine : les vues s'en servent pour limiter leurs raccourcis au calage affiché.
-->
<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import { ArrowLeft, Keyboard } from "@lucide/svelte";
  import { Button, Flyout, Select } from "#components/base";
  import type { ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import SyncShortcuts from "./SyncShortcuts.svelte";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { langName } from "#lib/stores/naming";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { syncEntries } from "#lib/inspector/syncEntries";

  let { title, file, trackKey = null, trackLabel = "", icon: Icon, class: cls = "", onclose, children, side, help = [], actions }: {
    title: string;
    file: AppFile;
    /** Piste calée (clé de `syncEntries`) : affiche le sélecteur de piste ; `null` = libellé fixe (`trackLabel`). */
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

  const entries = $derived(trackKey ? syncEntries(file, encoder.trackEdits[file.path], langName) : []);
  function pickTrack(key: string | null) {
    const e = entries.find((x) => x.key === key);
    if (e && key !== trackKey) syncView.open(e.request);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key !== "Escape" || e.defaultPrevented || isEditableTarget(e.target)) return;
    const t = e.target as Node | null;
    if (t && t !== document.body && !rootEl?.contains(t)) return;
    if ((t as Element | null)?.closest?.('[data-surface="flyout"]')) return;
    if (document.querySelector('[role="menu"], [aria-modal="true"], [data-surface="palette"], [data-surface="flyout"][data-state="open"]')) return;
    e.preventDefault();
    onclose();
  }

  // Focus dans le calage à l'ouverture : les raccourcis (Espace, ±100 ms…) répondent sans clic préalable.
  $effect(() => { rootEl?.querySelector<HTMLElement>(".sv-back")?.focus(); });
</script>

<svelte:window onkeydown={onKey} />

<section class="sv {cls}" aria-label="{title} — {file.filename}" bind:this={rootEl}>
  <header class="sv-head">
    <Button variant="ghost" size="sm" class="sv-back" title="Revenir à la file d'attente (Échap) ; le calage est conservé" onclick={onclose}>
      <ArrowLeft class="ico" aria-hidden="true" /><span>File d'attente</span>
    </Button>
    <span class="sv-sep" aria-hidden="true"></span>
    {#if Icon}<Icon class="ico sv-icon" aria-hidden="true" />{/if}
    <h1 class="sv-title">{title}</h1>
    <span class="sv-file" title={file.filename}>{file.filename}</span>
    {#if trackKey && entries.length > 0}
      <Select
        size="sm"
        class="sv-track"
        aria-label="Piste à caler"
        value={trackKey}
        onchange={pickTrack}
        options={entries.map((e) => ({ value: e.key, label: e.label }))}
      />
    {:else if trackLabel}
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
    {#if side}<aside class="sv-side" aria-label="Répliques et outils du calage">{@render side()}</aside>{/if}
  </div>
</section>

<style>
  .sv { container: sync / inline-size; flex: 1 1 0; min-height: 0; min-width: 0; display: flex; flex-direction: column; background: var(--color-layer-0); }
  .sv-head {
    flex: none; display: flex; align-items: center; gap: var(--sp-4); min-width: 0;
    height: var(--bar-h); padding: 0 var(--sp-5) 0 var(--sp-4);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .sv-head :global(.btn.sv-back) { flex: none; gap: var(--sp-2); font-weight: 400; color: var(--color-subtext); }
  .sv-head :global(.btn.sv-back:hover) { color: var(--color-text); }
  .sv-sep { flex: none; width: 1px; height: var(--sp-6); background: var(--color-border); }
  .sv-head :global(.sv-icon) { flex: none; color: var(--color-subtext); }
  .sv-title { flex: none; margin: 0; font-family: var(--font-display); font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .sv-file { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-subtext); }
  .sv-head :global(.sv-track) { flex: 0 1 18rem; min-width: 8rem; }
  .sv-track-label { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-text); }
  .sv-gap { flex: 1 1 0; }
  .sv-actions { flex: none; display: flex; align-items: center; gap: var(--sp-3); }

  .sv-body { flex: 1 1 0; min-height: 0; display: flex; }
  .sv-stage { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .sv-help-q { font-size: var(--fs-xs); font-weight: 600; }
  .sv-side {
    flex: none; width: 420px; min-height: 0; display: flex; flex-direction: column; overflow-y: auto;
    background: var(--color-layer-1); border-left: 1px solid var(--color-border);
  }
  /* Colonne étroite : la colonne passe sous la scène, l'ensemble défile. */
  @container sync (max-width: 760px) {
    .sv-body { flex-direction: column; overflow-y: auto; }
    .sv-stage { flex: none; min-height: 420px; }
    .sv-side { width: auto; height: 480px; flex: none; border-left: 0; border-top: 1px solid var(--color-border); }
    .sv-file { display: none; }
  }
</style>
