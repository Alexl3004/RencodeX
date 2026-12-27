<!--
  RenderView — tableau du lot de la vue « Lot en cours » (RunReview), sous ses cartes ; il défile avec la vue.
  Maquette L1-16 (« Lot en cours ») : un seul tableau
    Fichier (œuvre · épisode) · État · Avancement (barre par ligne) · Durée · Source · Sortie · Gain · Contrôles ·
    Destination. Les colonnes facultatives n'apparaissent que si au moins une ligne a une valeur : Sortie et Gain au
    premier fichier terminé (avant, rien à estimer), Contrôles au premier résultat de vérification ou de score.
    Fenêtre étroite : les colonnes se resserrent, puis Destination, Source et Contrôles se masquent (`runColumns`).
    · en cours : durée réelle (terminés), écoulée (en cours, d'après la vitesse), estimée (en attente) ; sortie et gain
      estimés d'après le taux de compression des terminés (« ≈ »), jamais inventés ;
    · contrôles : vérification et score qualité des terminés ;
    · destination : dossier réel (terminé), sinon prévu, en atténué (bibliothèque d'après le tri, sinon sortie) ;
      Ctrl+clic l'ouvre dans l'Explorateur (fichier sélectionné s'il est terminé) ;
  Gardés : clic = sélection, double-clic / Entrée = le fichier dans la file, clic droit / Maj+F10 = menu du fichier,
  ↑ ↓ Début Fin. Le bandeau, l'aperçu, le bilan et les actions sont ceux de RunReview. Lecture seule.
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { doneRatio, durText, estimateOutputMb, dirOf, rowControls, rowDestination, rowState, runColumns, type RunColumn } from "#lib/encoding/renderModel";
  import { effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { tailPath } from "#lib/review/reviewView";
  import { isOpenClick, OPEN_FOLDER_HINT, revealPath } from "#lib/revealPath";
  import type { TimelineBlock } from "#lib/encoding/batchTimeline";
  import { formatSize, frNum } from "#lib/utils";
  import type { AppFile, LibraryPreview } from "#lib/stores/types";

  const t = $derived(batchRun.timeline);
  const p = $derived(encoder.progress);
  const byPath = $derived(new Map(encoder.files.map((f) => [f.path, f] as const)));
  const batchFiles = $derived(t ? t.blocks.flatMap((b) => byPath.get(b.path) ?? []) : []);
  const runBlock = $derived(t?.blocks.find((b) => b.state === "run") ?? null);
  const ratio = $derived(doneRatio(batchFiles));
  /** Gain estimé (« ≈ −55 % ») d'après le taux des terminés. */
  const estGain = $derived(ratio !== null ? `≈ ${ratio <= 1 ? "−" : "+"}${frNum(Math.abs(1 - ratio) * 100, 0)} %` : "—");

  /** « Exiled Heavy Knight · S01E22 » : œuvre (TMDB ou nom nettoyé) et épisode ; sinon le nom de sortie. */
  function rowName(f: AppFile): string {
    const work = f.remote_kind?.title?.trim() || f.cleaned?.title?.trim() || "";
    const ep = f.cleaned?.season_episode?.trim() || "";
    return work ? [work, ep].filter(Boolean).join(" · ") : f.output_name;
  }
  /** Durée : encodage réel (terminé, échec), écoulée (en cours, durée encodée ÷ vitesse), estimée (en attente). */
  function rowDur(b: TimelineBlock, f: AppFile): string {
    if (b.state === "done" || b.state === "error") return durText(f.result?.encode_secs ?? 0);
    if (b.state === "run") return p && p.speed > 0.05 && f.duration_secs > 0 ? durText((f.duration_secs * b.progress) / p.speed) : "—";
    if (b.state === "next" && b.startMs !== null && b.endMs !== null) return `≈ ${Math.max(1, Math.round((b.endMs - b.startMs) / 60_000))} min`;
    return "—";
  }
  /** Sortie : taille obtenue (terminé) ou estimée (« ≈ »). */
  function rowOut(b: TimelineBlock, f: AppFile): string {
    if (b.state === "done" && f.result) return formatSize(f.result.encoded_mb, 0);
    if (b.state === "run" || b.state === "next") {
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
      if (!f) return [];
      const muted = b.state === "next" || b.state === "skipped";
      const gain = b.state === "done" ? (b.gain ?? "—") : b.state === "run" || b.state === "next" ? estGain : "—";
      return [{
        b, f, muted, gain,
        st: rowState(b, f, encoder.paused),
        dur: rowDur(b, f),
        src: rowSrc(f),
        out: rowOut(b, f),
        ctl: rowControls(b, f),
        dest: destFor(b, f),
        pct: b.state === "done" || b.state === "error" ? 100 : b.state === "run" ? b.progress * 100 : 0,
      }];
    });
  });
  /** Largeur du tableau (px) et retrait gauche + droite des rangées (2 × --sp-6, voir le style). */
  let tableW = $state(0);
  const ROW_INSET = 32;
  /** Colonnes qui ont quelque chose à montrer : les facultatives attendent qu'au moins une ligne ait une valeur. */
  const hasValue = $derived.by(() => {
    const s = new Set<RunColumn>(["name", "state", "bar", "src", "dest"]);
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
    selected = l.b.path;
  }

  // ── Tableau : sélection, clavier, menus ──
  let selected = $state<string | null>(null);
  let listEl = $state<HTMLDivElement | null>(null);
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
    if (!t) return;
    const i = t.blocks.findIndex((b) => b.path === path);
    let next = -1;
    if (e.key === "ArrowDown") next = Math.min(t.blocks.length - 1, i + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, i - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = t.blocks.length - 1;
    else if (e.key === "Enter") { e.preventDefault(); revealInQueue(path); return; }
    if (next < 0) return;
    e.preventDefault();
    e.stopPropagation();
    selected = t.blocks[next].path;
    listEl?.querySelector<HTMLElement>(`[data-rd-path="${CSS.escape(selected)}"]`)?.focus();
  }
  const tabRow = $derived(selected ?? runBlock?.path ?? t?.blocks[0]?.path ?? null);
</script>

<section class="rd" aria-label="Fichiers du lot en cours">
  <div class="rd-scroll" bind:clientWidth={tableW}>
    {#if t}
      <div class="rd-table" role="grid" aria-label="Fichiers du lot" bind:this={listEl}>
        <div class="rd-row rd-row--head" role="row" style:grid-template-columns={cols.template}>
          <span role="columnheader">Fichier</span><span role="columnheader">État</span><span role="columnheader">Avancement</span>
          {#if show.has("dur")}<span role="columnheader" title="Durée réelle (fichiers terminés), écoulée (en cours) ou estimée « ≈ » (en attente)">Durée</span>{/if}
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
            title={`${l.f.output_name}${l.f.output_ext}\nDouble-clic ou Entrée : afficher dans la file`}>
            <span class="c-name">{rowName(l.f)}</span>
            <!-- État (maquette) : « Terminé » en vert, « Encodage » en gras, « En attente » atténué ; les résultats de
                 vérification à voir et les échecs gardent leur libellé. -->
            <span class="c-st c-st--{l.st.tone}" title={l.st.text}>
              {#if b.state === "run"}{encoder.paused ? "En pause" : "Encodage"}
              {:else if b.state === "next"}En attente
              {:else if l.st.tone === "ok"}Terminé
              {:else}{l.st.text}{/if}
            </span>
            <span class="c-bar" role="progressbar" aria-label="Avancement" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(l.pct)}>
              <span class="c-fill c-fill--{b.state}" class:c-fill--paused={b.state === "run" && encoder.paused} style:width="{l.pct}%"></span>
            </span>
            {#if show.has("dur")}<span class="c-num" class:c-dim={l.muted} title={l.b.state === "next" ? "Durée estimée" : l.b.state === "run" ? "Durée écoulée" : undefined}>{l.dur}</span>{/if}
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
    {:else}
      <p class="rd-wait">Démarrage du lot…</p>
    {/if}
  </div>
</section>

<style>
  /* Dans le flux de RunReview (qui défile) : pas de défilement propre ; l'en-tête du tableau reste collé en haut de la vue.
     Retrait des rangées (--sp-6) + marge (--sp-4) = la marge des cartes (--sp-7) : texte aligné sur elles. */
  .rd { flex: none; min-width: 0; display: flex; flex-direction: column; padding: 0 var(--sp-4); background: var(--color-layer-0); }
  .rd-scroll { display: flex; flex-direction: column; }
  .rd-wait { margin: 0; padding: var(--sp-6) var(--sp-6); font-size: var(--fs-sm); color: var(--color-subtext); }

  /* Tableau du lot (maquettes L1-16 / L1-17) : en-tête en texte atténué, rangées de 36 px séparées par un filet
     en retrait, barre d'avancement par ligne. Survol, sélection et focus : grammaire du tableau de la file.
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
  /* Ligne en cours : liseré gauche (comme la file) et fond de survol. */
  .rd :global(.btn.rd-row--run) { box-shadow: var(--sh-row-bar); background-color: var(--row-hover); }
  /* Lignes à voir (bilan) : liseré gauche de la couleur du résultat ; le retrait compense sa largeur. */
  .rd :global(.btn.rd-row--sel), .rd :global(.btn.rd-row--sel:hover) { background-color: var(--row-selected); }
  .rd :global(.btn.rd-row:focus-visible) { box-shadow: var(--sh-focus-ring); }

  .c-name { min-width: 0; padding-right: var(--sp-5); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-body); }
  .c-st { min-width: 0; padding-right: var(--sp-4); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .c-st--ok { color: var(--color-success); }
  .c-st--run { font-weight: 600; }
  .c-st--warn { color: var(--color-warning); }
  .c-st--err { color: var(--color-danger); }
  .c-st--muted { color: var(--color-subtext); }
  /* Barre d'avancement : piste neutre ; terminé en vert, en cours en accent (en pause : avertissement), échec en rouge. */
  .c-bar { display: block; max-width: 140px; margin-right: var(--sp-6); height: var(--sp-2); border-radius: var(--sp-1); background: var(--color-track); overflow: hidden; }
  .c-fill { display: block; height: 100%; border-radius: inherit; }
  .c-fill--done { background: var(--color-success); }
  .c-fill--run { background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); }
  .c-fill--paused { background: var(--color-warning); }
  .c-fill--error { background: var(--color-danger); }
  .c-num { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
  .c-dim { color: var(--color-subtext); }
  .c-gain { font-weight: 600; color: var(--color-success); }
  /* Destination : fin du chemin (le dossier qui compte), chemin complet en infobulle. */
  .c-dest { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
