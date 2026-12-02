<!--
  RenderView — tableau du lot, à gauche du panneau Lot (LotPanel), posé par-dessus le bas de la file (restée montée).
  Maquettes L1-16 (« Lot en cours ») et L1-17 (« Lot terminé ») : un seul tableau
    Fichier (œuvre · épisode) · État · Avancement (barre par ligne) · Durée · Sortie · Gain.
    · en cours : durée réelle (terminés), écoulée (en cours, d'après la vitesse), estimée (en attente) ; sortie et gain
      estimés d'après le taux de compression des terminés (« ≈ »), jamais inventés ;
    · lot terminé : les lignes à voir (erreur, avertissement, ignoré) gardent un liseré de couleur.
  Gardés : clic = sélection, double-clic / Entrée = le fichier dans la file, clic droit / Maj+F10 = menu du fichier,
  ↑ ↓ Début Fin. L'en-tête est celui de LotPanel ; le bilan, l'aperçu et les actions sont à droite (RenderSummary).
  La frise du lot reste dans la barre du bas. Lecture seule : Pause / Annuler / Suivant restent dans la barre du bas.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { doneRatio, durText, estimateOutputMb, rowState } from "#lib/encoding/renderModel";
  import { buildBatchSummary, type BatchRowKind } from "#lib/stores/encoding/batchSummary";
  import type { TimelineBlock } from "#lib/encoding/batchTimeline";
  import { formatSize, frNum } from "#lib/utils";
  import type { AppFile } from "#lib/stores/types";

  const t = $derived(batchRun.timeline);
  const p = $derived(encoder.progress);
  const byPath = $derived(new Map(encoder.files.map((f) => [f.path, f] as const)));
  const batchFiles = $derived(t ? t.blocks.flatMap((b) => byPath.get(b.path) ?? []) : []);
  const runBlock = $derived(t?.blocks.find((b) => b.state === "run") ?? null);
  const ratio = $derived(doneRatio(batchFiles));
  /** Gain estimé (« ≈ −55 % ») d'après le taux des terminés. */
  const estGain = $derived(ratio !== null ? `≈ ${ratio <= 1 ? "−" : "+"}${frNum(Math.abs(1 - ratio) * 100, 0)} %` : "—");

  // ── Lot terminé : liseré des lignes à voir (mêmes calculs que la fenêtre « Synthèse du lot ») ──
  const isBilan = $derived(renderView.isBilan);
  const sv = $derived(isBilan && encoder.summary ? buildBatchSummary(encoder.summary) : null);
  const kindByPath = $derived(new Map((sv?.rows ?? []).map((r) => [r.path, r] as const)));
  const ALERT: Partial<Record<BatchRowKind, string>> = { error: "err", warning: "warn", skipped: "warn" };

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

<section class="rd" aria-label={isBilan ? "Fichiers du lot terminé" : "Fichiers du lot en cours"}>
  <div class="rd-scroll">
    {#if t}
      <div class="rd-table" role="grid" aria-label="Fichiers du lot" bind:this={listEl}>
        <div class="rd-row rd-row--head" role="row">
          <span role="columnheader">Fichier</span><span role="columnheader">État</span><span role="columnheader">Avancement</span>
          <span role="columnheader">Durée</span><span role="columnheader">Sortie</span><span role="columnheader">Gain</span>
        </div>
        {#each t.blocks as b (b.path)}
          {@const f = byPath.get(b.path)}
          {#if f}
            {@const st = rowState(b, f, encoder.paused)}
            {@const kr = kindByPath.get(b.path)}
            {@const alert = kr ? ALERT[kr.kind] : undefined}
            {@const name = rowName(f)}
            {@const pct = b.state === "done" || b.state === "error" ? 100 : b.state === "run" ? b.progress * 100 : 0}
            <Button variant="ghost" class="rd-row rd-row--{b.state} {alert ? `rd-row--${alert}` : ''} {selected === b.path ? 'rd-row--sel' : ''}" role="row"
              data-rd-path={b.path} tabindex={tabRow === b.path ? 0 : -1} aria-selected={selected === b.path}
              onclick={() => (selected = b.path)} ondblclick={() => revealInQueue(b.path)}
              oncontextmenu={(e) => openMenu(e, b.path)} onkeydown={(e) => onRowKey(e, b.path)} onfocus={() => (selected = b.path)}
              title={`${f.output_name}${f.output_ext}${kr?.detail ? `\n${kr.detail}` : ""}\nDouble-clic ou Entrée : afficher dans la file`}>
              <span class="c-name">{name}</span>
              <!-- État (maquette) : « Terminé » en vert, « Encodage » en gras, « En attente » atténué ; les résultats de
                   vérification à voir et les échecs gardent leur libellé. -->
              <span class="c-st c-st--{st.tone}">
                {#if b.state === "run"}{encoder.paused ? "En pause" : "Encodage"}
                {:else if b.state === "next"}En attente
                {:else if st.tone === "ok"}Terminé
                {:else}{st.text}{/if}
              </span>
              <span class="c-bar" role="progressbar" aria-label="Avancement" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(pct)}>
                <span class="c-fill c-fill--{b.state}" class:c-fill--paused={b.state === "run" && encoder.paused} style:width="{pct}%"></span>
              </span>
              <span class="c-num" class:c-dim={b.state === "next" || b.state === "skipped"}>{rowDur(b, f)}</span>
              <span class="c-num" class:c-dim={b.state === "next" || b.state === "skipped"}>{rowOut(b, f)}</span>
              {#if b.state === "done"}
                <span class="c-num c-gain">{b.gain ?? "—"}</span>
              {:else}
                <span class="c-num c-dim">{b.state === "run" || b.state === "next" ? estGain : "—"}</span>
              {/if}
            </Button>
          {/if}
        {/each}
      </div>
    {:else}
      <p class="rd-wait">Démarrage du lot…</p>
    {/if}
  </div>
</section>

<style>
  .rd { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--color-layer-0); }
  .rd-scroll { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; }
  .rd-wait { margin: 0; padding: var(--sp-6) var(--sp-6); font-size: var(--fs-sm); color: var(--color-subtext); }

  /* Tableau du lot (maquettes L1-16 / L1-17) : en-tête en texte atténué, rangées de 36 px séparées par un filet
     en retrait, barre d'avancement par ligne. Survol, sélection et focus : grammaire du tableau de la file. */
  .rd-table { display: flex; flex-direction: column; min-width: 840px; padding-bottom: var(--sp-5); }
  .rd :global(.rd-row) {
    display: grid; grid-template-columns: minmax(200px, 284px) 120px 220px 100px 120px minmax(64px, 1fr); align-items: center;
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
  .rd :global(.btn.rd-row--warn), .rd :global(.btn.rd-row--err) { border-left: 3px solid var(--color-warning); padding-left: calc(var(--sp-6) - 3px); }
  .rd :global(.btn.rd-row--err) { border-left-color: var(--color-danger); }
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
  .c-bar { display: block; width: 200px; height: var(--sp-2); border-radius: var(--sp-1); background: var(--color-track); overflow: hidden; }
  .c-fill { display: block; height: 100%; border-radius: inherit; }
  .c-fill--done { background: var(--color-success); }
  .c-fill--run { background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); }
  .c-fill--paused { background: var(--color-warning); }
  .c-fill--error { background: var(--color-danger); }
  .c-num { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
  .c-dim { color: var(--color-subtext); }
  .c-gain { font-weight: 600; color: var(--color-success); }
</style>
