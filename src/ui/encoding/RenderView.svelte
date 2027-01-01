<!--
  RenderView — tableau du lot de la vue « Lot en cours » (RunReview), sous la carte du fichier en cours ; il défile avec la vue.
  Tous les fichiers du lot SAUF celui en cours, qui a sa carte au-dessus, filtrés par l'onglet choisi (`filter`) :
    miniature · Fichier (œuvre · épisode, puis titre) · État · Durée · Taille (source → sortie) · Gain · Contrôles ·
    Destination. Les colonnes facultatives n'apparaissent que si au moins une ligne a une valeur : Gain au premier fichier
    terminé (avant, rien à estimer), Contrôles au premier résultat de vérification ou de score.
    Place comptée : les colonnes se resserrent, puis Destination, Contrôles et Durée se masquent (`runColumns`).
    · durée réelle (terminés) ou estimée (en attente) ; sortie et gain
      estimés d'après le taux de compression des terminés (« ≈ »), jamais inventés ;
    · contrôles : vérification et score qualité des terminés ;
    · destination : dossier réel (terminé), sinon prévu, en atténué (bibliothèque d'après le tri, sinon sortie) ;
      Ctrl+clic l'ouvre dans l'Explorateur (fichier sélectionné s'il est terminé) ;
  Clic ou ↑ ↓ : le fichier dans l'inspecteur, comme dans les revues avant et après le lot.
  Gardés : double-clic / Entrée = le fichier dans la file, clic droit / Maj+F10 = menu du fichier,
  ↑ ↓ Début Fin. La tête, l'aperçu, le bilan et les actions sont ceux de RunReview. Lecture seule.
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Button } from "#components/base";
  import RowThumb from "#components/fileTable/RowThumb.svelte";
  import { episodeTitleOf } from "#lib/fileTable/rowModel";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { doneRatio, durText, fileLabel, estimateOutputMb, dirOf, rowControls, rowDestination, rowState, runColumns, runTab, type RunColumn } from "#lib/encoding/renderModel";
  import { effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { tailPath } from "#lib/review/reviewView";
  import { isOpenClick, OPEN_FOLDER_HINT, revealPath } from "#lib/revealPath";
  import type { TimelineBlock } from "#lib/encoding/batchTimeline";
  import { formatSize, frNum } from "#lib/utils";
  import type { AppFile, LibraryPreview } from "#lib/stores/types";

  /** Onglet choisi (`runTab`) ; « all » : tous. */
  let { filter = "all" }: { filter?: string } = $props();

  const t = $derived(batchRun.timeline);
  const byPath = $derived(new Map(encoder.files.map((f) => [f.path, f] as const)));
  const batchFiles = $derived(t ? t.blocks.flatMap((b) => byPath.get(b.path) ?? []) : []);
  const ratio = $derived(doneRatio(batchFiles));
  /** Gain estimé (« ≈ −55 % ») d'après le taux des terminés. */
  const estGain = $derived(ratio !== null ? `≈ ${ratio <= 1 ? "−" : "+"}${frNum(Math.abs(1 - ratio) * 100, 0)} %` : "—");

  /** Durée : encodage réel (terminé, échec) ou estimée (en attente). */
  function rowDur(b: TimelineBlock, f: AppFile): string {
    if (b.state === "done" || b.state === "error") return durText(f.result?.encode_secs ?? 0);
    if (b.state === "next" && b.startMs !== null && b.endMs !== null) return `≈ ${Math.max(1, Math.round((b.endMs - b.startMs) / 60_000))} min`;
    return "—";
  }
  /** Sortie : taille obtenue (terminé) ou estimée (« ≈ »). */
  function rowOut(b: TimelineBlock, f: AppFile): string {
    if (b.state === "done" && f.result) return formatSize(f.result.encoded_mb, 0);
    if (b.state === "next") {
      const est = estimateOutputMb(f.size_mb, ratio);
      return est !== null ? `≈ ${formatSize(est, 0)}` : "—";
    }
    return "—";
  }

  /** Source : taille d'origine (mesurée par l'encodage si terminé, sinon celle de la file). */
  function rowSrc(f: AppFile): string {
    const mb = f.result?.original_mb || f.size_mb;
    return mb > 0 ? formatSize(mb, 0) : "—";
  }

  /** Taille : source, puis sortie dès qu'elle est connue ou estimable. */
  function rowSize(b: TimelineBlock, f: AppFile): string {
    const out = rowOut(b, f);
    return out === "—" ? rowSrc(f) : `${rowSrc(f)} → ${out}`;
  }

  // ── Destination prévue des fichiers pas encore terminés : même aperçu Rust que l'inspecteur, mais à partir des jobs
  // du lot tel qu'il est parti (rangement décoché au récapitulatif, dossier de sortie changé : compris). Absente = le
  // dossier de sortie du job. Une demande par job (clé `job_id` : un nouveau lot redemande), jamais annulée ni répétée :
  // la liste des fichiers change à chaque progression.
  const jobByPath = $derived(new Map(encoder.batchJobs.map((j) => [j.input_path, j] as const)));
  let planned = $state<Map<string, string>>(new Map());
  const asked = new Set<string>();
  $effect(() => {
    const todo = encoder.batchJobs.filter((j) => !asked.has(j.job_id));
    for (const j of todo) {
      asked.add(j.job_id);
      const fileName = j.output_path.split(/[\\/]/).pop() ?? "";
      void invoke<LibraryPreview>("preview_library_path", { job: j.library_sort, fileName })
        .then((r) => (r.status === "ok" ? (r.dir ?? (r.path ? dirOf(r.path) : "")) : ""))
        .catch(() => "")
        .then((dir) => { planned = new Map(planned).set(j.job_id, dir); });
    }
  });

  /** Destination d'une ligne : celle du job du lot (aperçu du tri, sinon son dossier de sortie). */
  function destFor(b: TimelineBlock, f: AppFile) {
    const j = jobByPath.get(b.path);
    const out = j ? dirOf(j.output_path) : effectiveOutputDir(f, encoder.outputDir);
    return rowDestination(b, f, (j && planned.get(j.job_id)) || null, out);
  }

  // ── Lignes et colonnes ──
  const lines = $derived.by(() => {
    if (!t) return [];
    return t.blocks.flatMap((b) => {
      const f = byPath.get(b.path);
      if (!f || b.state === "run") return []; // le fichier en cours a sa carte
      if (filter !== "all" && runTab(b, f) !== filter) return [];
      const muted = b.state === "next" || b.state === "cancelled" || b.state === "skipped";
      const gain = b.state === "done" ? (b.gain ?? "—") : b.state === "next" ? estGain : "—";
      return [{
        b, f, muted, gain,
        st: rowState(b, f, encoder.paused),
        dur: rowDur(b, f),
        size: rowSize(b, f),
        ctl: rowControls(b, f),
        dest: destFor(b, f),
        label: fileLabel(f),
        title: episodeTitleOf(f.filename, f.cleaned) || (f.output_name === fileLabel(f).work ? "" : `${f.output_name}${f.output_ext}`),
      }];
    });
  });
  /** État court : « À vérifier » plutôt que « Terminé · à vérifier » (texte entier en infobulle). */
  function stateLabel(l: (typeof lines)[number]): string {
    if (l.b.state === "next") return "En attente";
    if (l.b.state !== "done" || l.st.tone === "ok") return l.st.tone === "ok" ? "Terminé" : l.st.text;
    const short = l.st.text.split(" · ").pop()!;
    return short.charAt(0).toUpperCase() + short.slice(1);
  }
  /** Largeur du tableau (px), et ce que prennent marges, miniature et gouttières des rangées (voir le style). */
  let tableW = $state(0);
  const ROW_INSET = 176;
  /** Colonnes qui ont quelque chose à montrer : les facultatives attendent qu'au moins une ligne ait une valeur. */
  const hasValue = $derived.by(() => {
    const s = new Set<RunColumn>(["name", "state", "size", "dest"]);
    if (lines.some((l) => l.dur !== "—")) s.add("dur");
    if (lines.some((l) => l.gain !== "—")) s.add("gain");
    if (lines.some((l) => l.ctl !== null)) s.add("ctl");
    return s;
  });
  const cols = $derived(runColumns(Math.max(0, tableW - ROW_INSET), hasValue));
  const show = $derived(cols.shown);

  /** Ctrl+clic sur la destination : l'Explorateur, sur le fichier s'il est terminé, sinon sur le dossier (ou le plus proche existant). */
  function onRowClick(e: MouseEvent, l: (typeof lines)[number]) {
    if (isOpenClick(e) && l.dest && (e.target as Element | null)?.closest(".c-dest")) {
      void revealPath(l.dest.exact && l.f.result?.output_path ? l.f.result.output_path : l.dest.dir);
      return;
    }
    pick(l.b.path);
    inspectorPanel.reveal();
  }

  // ── Tableau : sélection, clavier, menus ──
  let selected = $state<string | null>(null);
  let listEl = $state<HTMLDivElement | null>(null);
  /** Ligne choisie (clic, flèches) : l'inspecteur la montre, même si le lot a été lancé depuis une sélection. */
  function pick(path: string) {
    selected = path;
    inspector.focusSingle(path);
    inspectorPanel.lotTab = "file";
  }
  function revealInQueue(path: string) {
    inspector.setFocusedPath(path);
    renderView.show(false);
  }
  function openMenu(e: MouseEvent, path: string) {
    e.preventDefault();
    selected = path;
    window.dispatchEvent(new CustomEvent("queue:file-menu", { detail: { x: e.clientX, y: e.clientY, path } }));
  }
  function onRowKey(e: KeyboardEvent, path: string) {
    const i = lines.findIndex((l) => l.b.path === path);
    let next = -1;
    if (e.key === "ArrowDown") next = Math.min(lines.length - 1, i + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, i - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = lines.length - 1;
    else if (e.key === "Enter") { e.preventDefault(); revealInQueue(path); return; }
    if (next < 0) return;
    e.preventDefault();
    e.stopPropagation();
    const target = lines[next].b.path;
    pick(target);
    listEl?.querySelector<HTMLElement>(`[data-rd-path="${CSS.escape(target)}"]`)?.focus();
  }
  /** Ligne atteinte par Tab : la sélection, sinon la première (la ligne sélectionnée peut être passée « en cours »). */
  const tabRow = $derived(lines.some((l) => l.b.path === selected) ? selected : (lines[0]?.b.path ?? null));
</script>

{#if lines.length > 0}
<div class="rd lot-panel lot-panel--first lot-panel--last" role="grid" aria-label="Les autres fichiers du lot" bind:this={listEl} bind:clientWidth={tableW} style:--rd-cols={cols.template}>
  <div class="rd-head" role="row">
    <span role="columnheader" class="rd-first">Fichier</span><span role="columnheader">État</span>
    {#if show.has("dur")}<span role="columnheader" title="Durée réelle (fichiers terminés) ou estimée « ≈ » (en attente)">Durée</span>{/if}
    {#if show.has("size")}<span role="columnheader" title="Taille d'origine, puis taille obtenue ou estimée « ≈ »">Taille</span>{/if}
    {#if show.has("gain")}<span role="columnheader">Gain</span>{/if}
    {#if show.has("ctl")}<span role="columnheader">Contrôles</span>{/if}
    {#if show.has("dest")}<span role="columnheader">Destination</span>{/if}
  </div>
  {#each lines as l (l.b.path)}
    {@const b = l.b}
    <Button variant="ghost" class="lot-row rd-row {selected === b.path ? 'lot-row--focus' : ''}" role="row"
      data-rd-path={b.path} tabindex={tabRow === b.path ? 0 : -1} aria-selected={selected === b.path}
      onclick={(e: MouseEvent) => onRowClick(e, l)} ondblclick={() => revealInQueue(b.path)}
      oncontextmenu={(e) => openMenu(e, b.path)} onkeydown={(e) => onRowKey(e, b.path)} onfocus={() => (selected = b.path)}
      title={`${l.f.output_name}${l.f.output_ext}\nClic : montrer dans l'inspecteur · Double-clic ou Entrée : afficher dans la file`}>
      <span class="lot-thumb"><RowThumb file={l.f} kind="capture" /></span>
      <span class="lot-name">
        <!-- Place comptée : l'œuvre se coupe, jamais l'épisode (seul repère d'une ligne à l'autre dans une série). -->
        <span class="c-name"><span class="cut">{l.label.work}</span>{#if l.label.episode}<span class="c-ep">&nbsp;· {l.label.episode}</span>{/if}</span>
        {#if l.title}<span class="lot-sub cut">{l.title}</span>{/if}
      </span>
      <span class="lot-state lot-state--{l.st.tone}" title={l.st.text}><span class="cut">{stateLabel(l)}</span></span>
      {#if show.has("dur")}<span class="cut" class:dim={l.muted} title={b.state === "next" ? "Durée estimée" : undefined}>{l.dur}</span>{/if}
      {#if show.has("size")}<span class="cut" class:dim={l.muted}>{l.size}</span>{/if}
      {#if show.has("gain")}<span class="cut" class:ok={b.state === "done" && l.gain.startsWith("−")} class:dim={b.state !== "done"}>{l.gain}</span>{/if}
      {#if show.has("ctl")}
        <span class="cut {l.ctl && l.ctl.tone !== 'muted' && l.ctl.tone !== 'ok' ? l.ctl.tone : 'dim'}" title={l.ctl?.text}>{l.ctl?.text ?? "—"}</span>
      {/if}
      {#if show.has("dest")}
        <span class="c-dest cut" class:dim={!l.dest?.exact}
          title={l.dest ? `${l.dest.exact ? "" : "Prévu : "}${l.dest.dir}\n${OPEN_FOLDER_HINT}` : undefined}>
          {l.dest ? tailPath(l.dest.dir) : "—"}
        </span>
      {/if}
    </Button>
  {/each}
</div>
{:else if filter !== "all"}
  <div class="lot-none lot-panel lot-panel--first lot-panel--last"><b>Aucun autre fichier ici</b>Revenez à l'onglet « Tous » pour voir le lot entier.</div>
{/if}

<style>
  /* Panneau de RunReview (lot.css) : il défile avec la vue. Colonnes : gabarit de `runColumns`, adapté à la largeur. */
  .rd { overflow: hidden; }
  .rd-head {
    display: grid; grid-template-columns: var(--rd-cols); column-gap: var(--sp-4); align-items: center; height: var(--head-h);
    padding: 0 var(--sp-4) 0 calc(68px + var(--sp-5) + var(--sp-4)); font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .rd-head > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rd-first { margin-left: calc(-68px - var(--sp-4)); }
  /* Les rangées sont des <Button> : on remplace son contenu centré par la grille. */
  .rd :global(.btn.rd-row) {
    grid-template-columns: 68px var(--rd-cols); column-gap: var(--sp-4); justify-content: start; width: 100%; height: auto;
    border-width: 1px 0 0; border-radius: 0; background-color: transparent; font-size: var(--fs-xs); font-weight: 400; text-align: left; color: var(--color-text);
  }
  .rd :global(.btn.rd-row:hover) { background-color: var(--row-hover); }
  .rd :global(.btn.rd-row.lot-row--focus), .rd :global(.btn.rd-row.lot-row--focus:hover) { background-color: var(--row-selected); }
  .rd :global(.btn.rd-row:focus-visible) { box-shadow: var(--sh-focus-ring); }
  .c-name { display: flex; min-width: 0; white-space: nowrap; font-size: var(--fs-body); font-weight: 600; }
  .c-ep { flex: none; }
</style>
