<!--
  RenderView — tableau du lot de la vue « Lot en cours » (RunReview), sous la carte du fichier en cours ; il défile avec la vue.
  Tous les fichiers du lot SAUF celui en cours, qui a sa carte au-dessus :
    Fichier (œuvre · épisode) · État · Durée · Source · Sortie · Gain · Contrôles · Destination. Les colonnes facultatives
    n'apparaissent que si au moins une ligne a une valeur : Sortie et Gain au premier fichier terminé (avant, rien à
    estimer), Contrôles au premier résultat de vérification ou de score.
    Fenêtre étroite : les colonnes se resserrent, puis Destination, Source, Contrôles et Durée se masquent (`runColumns`).
    · durée réelle (terminés) ou estimée (en attente) ; sortie et gain
      estimés d'après le taux de compression des terminés (« ≈ »), jamais inventés ;
    · contrôles : vérification et score qualité des terminés ;
    · destination : dossier réel (terminé), sinon prévu, en atténué (bibliothèque d'après le tri, sinon sortie) ;
      Ctrl+clic l'ouvre dans l'Explorateur (fichier sélectionné s'il est terminé) ;
  Clic ou ↑ ↓ : le fichier dans l'inspecteur, comme dans les revues avant et après le lot.
  Gardés : double-clic / Entrée = le fichier dans la file, clic droit / Maj+F10 = menu du fichier,
  ↑ ↓ Début Fin. Le bandeau, l'aperçu, le bilan et les actions sont ceux de RunReview. Lecture seule.
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { doneRatio, durText, fileLabel, estimateOutputMb, dirOf, rowControls, rowDestination, rowState, runColumns, type RunColumn } from "#lib/encoding/renderModel";
  import { effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { tailPath } from "#lib/review/reviewView";
  import { isOpenClick, OPEN_FOLDER_HINT, revealPath } from "#lib/revealPath";
  import type { TimelineBlock } from "#lib/encoding/batchTimeline";
  import { formatSize, frNum } from "#lib/utils";
  import type { AppFile, LibraryPreview } from "#lib/stores/types";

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
      const muted = b.state === "next" || b.state === "cancelled" || b.state === "skipped";
      const gain = b.state === "done" ? (b.gain ?? "—") : b.state === "next" ? estGain : "—";
      return [{
        b, f, muted, gain,
        st: rowState(b, f, encoder.paused),
        dur: rowDur(b, f),
        src: rowSrc(f),
        out: rowOut(b, f),
        ctl: rowControls(b, f),
        dest: destFor(b, f),
        label: fileLabel(f),
      }];
    });
  });
  /** Largeur du tableau (px) et retrait gauche + droite des rangées (2 × --sp-6, voir le style). */
  let tableW = $state(0);
  const ROW_INSET = 32;
  /** Colonnes qui ont quelque chose à montrer : les facultatives attendent qu'au moins une ligne ait une valeur. */
  const hasValue = $derived.by(() => {
    const s = new Set<RunColumn>(["name", "state", "src", "dest"]);
    if (lines.some((l) => l.dur !== "—")) s.add("dur");
    if (lines.some((l) => l.out !== "—")) s.add("out");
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
  }

  // ── Tableau : sélection, clavier, menus ──
  let selected = $state<string | null>(null);
  let listEl = $state<HTMLDivElement | null>(null);
  /** Ligne choisie (clic, flèches) : l'inspecteur la montre, même si le lot a été lancé depuis une sélection. */
  function pick(path: string) {
    selected = path;
    inspector.focusSingle(path);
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
<section class="rd" aria-labelledby="rd-title">
  <h3 class="rd-title" id="rd-title">Les autres fichiers du lot</h3>
  <div class="rd-scroll" bind:clientWidth={tableW}>
      <div class="rd-table" role="grid" aria-labelledby="rd-title" bind:this={listEl}>
        <div class="rd-row rd-row--head" role="row" style:grid-template-columns={cols.template}>
          <span role="columnheader">Fichier</span><span role="columnheader">État</span>
          {#if show.has("dur")}<span role="columnheader" title="Durée réelle (fichiers terminés) ou estimée « ≈ » (en attente)">Durée</span>{/if}
          {#if show.has("src")}<span role="columnheader">Source</span>{/if}
          {#if show.has("out")}<span role="columnheader">Sortie</span>{/if}
          {#if show.has("gain")}<span role="columnheader">Gain</span>{/if}
          {#if show.has("ctl")}<span role="columnheader">Contrôles</span>{/if}
          {#if show.has("dest")}<span role="columnheader">Destination</span>{/if}
        </div>
        {#each lines as l (l.b.path)}
          {@const b = l.b}
          <Button variant="ghost" class="rd-row rd-row--{b.state} {selected === b.path ? 'rd-row--sel' : ''}" role="row"
            style="grid-template-columns: {cols.template}"
            data-rd-path={b.path} tabindex={tabRow === b.path ? 0 : -1} aria-selected={selected === b.path}
            onclick={(e: MouseEvent) => onRowClick(e, l)} ondblclick={() => revealInQueue(b.path)}
            oncontextmenu={(e) => openMenu(e, b.path)} onkeydown={(e) => onRowKey(e, b.path)} onfocus={() => (selected = b.path)}
            title={`${l.f.output_name}${l.f.output_ext}\nClic : montrer dans l'inspecteur · Double-clic ou Entrée : afficher dans la file`}>
            <span class="c-name"><span class="c-work">{l.label.work}</span>{#if l.label.episode}<span class="c-ep">&nbsp;· {l.label.episode}</span>{/if}</span>
            <!-- État (maquette) : « Terminé » en vert, « En attente » atténué ; les résultats de
                 vérification à voir et les échecs gardent leur libellé. -->
            <span class="c-st c-st--{l.st.tone}" title={l.st.text}>
              {#if b.state === "next"}En attente
              {:else if l.st.tone === "ok"}Terminé
              {:else}{l.st.text}{/if}
            </span>
            {#if show.has("dur")}<span class="c-num" class:c-dim={l.muted} title={b.state === "next" ? "Durée estimée" : undefined}>{l.dur}</span>{/if}
            {#if show.has("src")}<span class="c-num" class:c-dim={l.muted}>{l.src}</span>{/if}
            {#if show.has("out")}<span class="c-num" class:c-dim={l.muted}>{l.out}</span>{/if}
            {#if show.has("gain")}<span class="c-num" class:c-gain={b.state === "done" && l.gain !== "—"} class:c-dim={b.state !== "done"}>{l.gain}</span>{/if}
            {#if show.has("ctl")}
              {#if l.ctl}<span class="c-st c-st--{l.ctl.tone}" title={l.ctl.text}>{l.ctl.text}</span>{:else}<span class="c-num c-dim">—</span>{/if}
            {/if}
            {#if show.has("dest")}
              <span class="c-dest" class:c-dim={!l.dest?.exact}
                title={l.dest ? `${l.dest.exact ? "" : "Prévu : "}${l.dest.dir}\n${OPEN_FOLDER_HINT}` : undefined}>
                {l.dest ? tailPath(l.dest.dir) : "—"}
              </span>
            {/if}
          </Button>
        {/each}
      </div>
  </div>
</section>
{/if}

<style>
  /* Dans le flux de RunReview (qui défile) : pas de défilement propre ; l'en-tête du tableau reste collé en haut de la vue.
     Le retrait des rangées (--sp-6) sort de la colonne : le texte s'aligne sur le bord de la carte. */
  .rd { flex: none; min-width: 0; display: flex; flex-direction: column; margin: 0 calc(-1 * var(--sp-6)); background: var(--color-layer-0); }
  .rd-scroll { display: flex; flex-direction: column; }
  .rd-title { margin: 0; padding: var(--sp-6) var(--sp-6) var(--sp-2); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }

  /* Tableau du lot (maquettes L1-16 / L1-17) : en-tête en texte atténué, rangées de 36 px séparées par un filet
     en retrait. Survol, sélection et focus : grammaire du tableau de la file.
     Colonnes : gabarit en ligne (`runColumns`), adapté à la largeur ; dernier recours, la vue défile. */
  .rd-table { display: flex; flex-direction: column; min-width: min-content; padding-bottom: var(--sp-5); }
  /* Les rangées sont des <Button> : sans `justify-content` et `gap`, celles de .btn (contenu centré, 6 px) décaleraient
     les colonnes par rapport à l'en-tête et feraient déborder la rangée à gauche, hors du défilement. */
  .rd :global(.rd-row) {
    display: grid; align-items: center;
    justify-content: start; gap: 0;
    width: 100%; height: 36px; min-height: 0; padding: 0 var(--sp-6); border: 0; border-radius: 0;
    background-image: linear-gradient(var(--row-line), var(--row-line));
    background-size: calc(100% - 2 * var(--sp-6)) 1px; background-position: var(--sp-6) 100%; background-repeat: no-repeat;
    font-size: var(--fs-xs); font-weight: 400; text-align: left; color: var(--color-text);
  }
  .rd .rd-row--head {
    position: sticky; top: 0; z-index: 1; height: var(--head-h); background-color: var(--color-layer-0); color: var(--color-subtext);
  }
  .rd :global(.btn.rd-row:hover) { background-color: var(--row-hover); }
  .rd :global(.btn.rd-row--sel), .rd :global(.btn.rd-row--sel:hover) { background-color: var(--row-selected); }
  .rd :global(.btn.rd-row:focus-visible) { box-shadow: var(--sh-focus-ring); }

  /* Place comptée : l'œuvre se coupe, jamais l'épisode (seul repère d'une ligne à l'autre dans une série). */
  .c-name { display: flex; min-width: 0; padding-right: var(--sp-5); white-space: nowrap; font-size: var(--fs-body); }
  .c-work { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .c-ep { flex: none; }
  .c-st { min-width: 0; padding-right: var(--sp-4); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .c-st--ok { color: var(--color-success); }
  .c-st--warn { color: var(--color-warning); }
  .c-st--err { color: var(--color-danger); }
  .c-st--muted { color: var(--color-subtext); }
  .c-num { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
  .c-dim { color: var(--color-subtext); }
  .c-gain { font-weight: 600; color: var(--color-success); }
  /* Destination : fin du chemin (le dossier qui compte), chemin complet en infobulle. */
  .c-dest { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
