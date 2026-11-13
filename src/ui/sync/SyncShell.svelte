<!--
  SyncShell — cadre du calage affiché EN PLACE dans la colonne centrale (direction Studio) ; l'inspecteur reste visible.
    Barre de tête (hauteur des barres) : « ← File d'attente », titre, fichier, sélecteur de piste (passer d'une piste à
    l'autre sans ressortir : le brouillon de chaque piste est gardé), actions à droite (Annuler, Appliquer…).
    Corps : scène (visionneuse, lecture, frise) à gauche, panneau de réglages à droite (sections à filets, comme
    l'inspecteur) ; sous 760 px de large, le panneau passe sous la scène.
  Retour à la file : bouton, ou Échap depuis le calage hors champ de saisie / menu / modale (session conservée).
  `class` est posé sur la racine : les vues s'en servent pour limiter leurs raccourcis au calage affiché.
-->
<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import { ArrowLeft } from "@lucide/svelte";
  import { Button, Select } from "#components/base";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { langName } from "#lib/stores/naming";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { syncEntries } from "#lib/inspector/syncEntries";

  let { title, file, trackKey = null, trackLabel = "", icon: Icon, class: cls = "", onclose, children, panel, actions }: {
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
    /** Panneau de réglages (sections). */
    panel: Snippet;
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
    if (document.querySelector('[role="menu"], [aria-modal="true"], [data-surface="palette"]')) return;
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
    {#if actions}<div class="sv-actions">{@render actions()}</div>{/if}
  </header>
  <div class="sv-body">
    <div class="sv-stage">{@render children()}</div>
    <aside class="sv-panel" aria-label="Réglages du calage">{@render panel()}</aside>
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
  .sv-panel {
    flex: none; width: 340px; min-height: 0; overflow-y: auto;
    background: var(--color-layer-1); border-left: 1px solid var(--color-border);
  }
  /* Colonne étroite : le panneau passe sous la scène, l'ensemble défile. */
  @container sync (max-width: 760px) {
    .sv-body { flex-direction: column; overflow-y: auto; }
    .sv-stage { flex: none; min-height: 420px; }
    .sv-panel { width: auto; overflow: visible; border-left: 0; border-top: 1px solid var(--color-border); }
    .sv-file { display: none; }
  }
</style>
