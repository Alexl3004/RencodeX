<!--
  CueList — colonne de droite du calage d'un sous-titre texte : toutes les répliques, toujours visibles, et leur édition
  sur place. Rien à chercher dans des sections :
    · barre d'outils : recherche (filtre la liste) + bascule « Remplacer » au même endroit ; « Nouvelle ici » ;
      « Nettoyer ▾ » (SDH, balises, durées) ; « Style ▾ » (styles ASS / aperçu du texte) ; annuler / rétablir ;
    · liste virtualisée : clic = aller à la réplique et l'ouvrir ; Maj + clic = l'ouvrir sans bouger l'image ;
      la réplique ouverte déploie son éditeur (CueEditor inline) sous sa ligne ; Échap ou × la referme ;
      ↑ / ↓ / Début / Fin sur une ligne passent à la voisine ;
    · pied : nombre de répliques, « Modifié · Revenir au fichier ».
  Sans réplique ouverte, la liste suit la réplique en cours de lecture. Logique : `syncStore` (inchangée).
-->
<script lang="ts">
  import { tick } from "svelte";
  import { Button, Field, Flyout, Menu, MenuItem, MenuSeparator, Switch } from "#components/base";
  import { ArrowLeftToLine, ArrowRightToLine, ChevronDown, Copy, Crosshair, Merge, Play, Plus, Redo2, Replace, Scissors, Trash2, Undo2, X } from "@lucide/svelte";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { appLog } from "#lib/stores/app/appLog";
  import { notice } from "#lib/stores/app/notice.svelte";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { cueLine, filterCues, formatTimestamp } from "#lib/subtitles/syncModel";
  import { countMatches, MIN_CUE_MS } from "#lib/subtitles/cueEdits";
  import { cueWindow, scrollToRow, type CueWindowInput } from "#lib/sync/cueListWindow";
  import CueEditor from "./CueEditor.svelte";
  import StyleEditor from "./StyleEditor.svelte";
  import PreviewDisplay from "./PreviewDisplay.svelte";

  const ROW_H = 28;
  let { sync, mp4 }: { sync: SyncStore; mp4: boolean } = $props();

  // ── Recherche / remplacement ──────────────────────────────────────────────────────────────────────
  let query = $state("");
  let replaceOpen = $state(false);
  let replacement = $state("");
  let caseSensitive = $state(false);
  let result = $state<string | null>(null);
  const matches = $derived(replaceOpen && query ? countMatches(sync.originalTrack, query, caseSensitive) : 0);
  const plural = (n: number) => (n > 1 ? `${n} répliques modifiées` : n === 1 ? "1 réplique modifiée" : "Rien à modifier");
  const report = (n: number) => { result = plural(n) + (n > 0 ? " · Ctrl+Z pour annuler" : ""); };
  let cleanOpen = $state(false);
  let message = $state<string | null>(null);

  // ── Liste fenêtrée, réplique ouverte comprise ─────────────────────────────────────────────────────
  let scrollTop = $state(0);
  let viewH = $state(400);
  let editorH = $state(220);
  let el = $state<HTMLDivElement | null>(null);

  const rows = $derived(filterCues(sync.currentTrack.cues, query));
  const openPos = $derived.by(() => {
    const sel = sync.selectedCueIndex;
    if (sel === null) return null;
    const p = rows.findIndex((r) => r.index === sel);
    return p < 0 ? null : p;
  });
  const geo = (top: number, expanded: number | null): CueWindowInput => ({ total: rows.length, scrollTop: top, viewH, rowH: ROW_H, expanded, expandedH: editorH });
  const win = $derived(cueWindow(geo(scrollTop, openPos)));
  const visible = $derived(rows.slice(win.start, win.end).map((r, k) => ({ ...r, pos: win.start + k })));
  const ts = (ms: number) => formatTimestamp(ms).replace(",", ".");

  function reveal(pos: number, expanded: number | null) {
    if (!el) return;
    const t = scrollToRow(geo(el.scrollTop, expanded), pos);
    if (t !== null) el.scrollTop = t;
  }

  // Réplique ouverte : la montrer entière (après mesure de l'éditeur).
  $effect(() => {
    const p = openPos;
    if (p === null) return;
    void tick().then(() => reveal(p, p));
  });
  // Sans réplique ouverte : suivre la lecture.
  $effect(() => {
    if (openPos !== null) return;
    const p = rows.findIndex((r) => r.index === sync.activeIndex);
    if (p >= 0) reveal(p, null);
  });

  function pick(index: number, shift: boolean) {
    message = null;
    sync.selectCue(index);
    if (!shift) sync.setTimeMs(sync.currentTrack.cues[index].startMs);
  }
  function close() {
    const sel = sync.selectedCueIndex;
    sync.selectCue(null);
    if (sel !== null) void tick().then(() => el?.querySelector<HTMLElement>(`[data-cue="${sel}"]`)?.focus());
  }

  function rowKey(e: KeyboardEvent, pos: number, index: number) {
    let next = -1;
    if (e.key === "Enter") { e.preventDefault(); pick(index, e.shiftKey); return; }
    if (e.key === "Escape" && sync.selectedCueIndex !== null) { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === "ArrowDown") next = Math.min(rows.length - 1, pos + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, pos - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = rows.length - 1;
    else return;
    e.preventDefault();
    e.stopPropagation();
    const target = rows[next].index;
    pick(target, e.shiftKey);
    void tick().then(() => el?.querySelector<HTMLElement>(`[data-cue="${target}"]`)?.focus());
  }
  function editorKey(e: KeyboardEvent) {
    // Échap dans l'éditeur (sauf annulation d'un temps en cours de saisie) : referme la réplique sans quitter le calage.
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }
  let editorEl = $state<HTMLDivElement | null>(null);
  $effect(() => {
    const node = editorEl;
    if (!node) return;
    node.addEventListener("keydown", editorKey);
    return () => node.removeEventListener("keydown", editorKey);
  });
  // ── Menu contextuel d'une réplique (clic droit, Maj+F10 / touche Menu) ─────────────────────────────
  // Le clic droit ouvre la réplique sans bouger l'image (comme Maj + clic) : les actions « à l'image affichée »
  // portent sur l'image actuelle, et couper / fusionner / supprimer agissent sur la réplique sélectionnée (syncStore).
  let ctx = $state<{ x: number; y: number; index: number } | null>(null);
  function openCtx(e: MouseEvent, index: number) {
    e.preventDefault();
    const at = menuPoint(e);
    if (sync.selectedCueIndex !== index) pick(index, true);
    ctx = { ...at, index };
  }
  /** Lit la réplique visée AVANT de fermer le menu ; une erreur du store s'affiche sous la barre d'outils. */
  function ctxAct(fn: (index: number) => string | null | void) {
    if (!ctx) return;
    const i = ctx.index;
    ctx = null;
    result = null;
    message = fn(i) ?? null;
  }
  async function copyText(index: number) {
    try {
      await navigator.clipboard.writeText(sync.currentTrack.cues[index]?.text ?? "");
      notice.show("Texte copié");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
      notice.show("Copie impossible : presse-papiers indisponible");
    }
  }
  const ctxCue = $derived(ctx ? (sync.currentTrack.cues[ctx.index] ?? null) : null);
  /** Image affichée DANS la réplique : condition pour la couper (sinon le store refuse avec un message). */
  const playheadInside = $derived(!!ctxCue && sync.currentTimeMs > ctxCue.startMs && sync.currentTimeMs < ctxCue.endMs);

  const focusIndex = $derived(sync.selectedCueIndex ?? rows[win.start]?.index ?? null);
</script>

<div class="cl">
  <div class="cl-tools">
    <div class="cl-row">
      <Field size="sm" class="cl-search" placeholder="Rechercher dans les répliques" aria-label="Rechercher dans les répliques" bind:value={query} oninput={() => (result = null)} />
      {#if query}<Button size="sm" variant="ghost" aria-label="Effacer la recherche" title="Effacer la recherche" onclick={() => { query = ""; result = null; }}><X class="ico" aria-hidden="true" /></Button>{/if}
      <Button size="sm" variant={replaceOpen ? "secondary" : "ghost"} aria-label="Remplacer" aria-pressed={replaceOpen} title="Rechercher et remplacer" onclick={() => { replaceOpen = !replaceOpen; result = null; }}><Replace class="ico" aria-hidden="true" /></Button>
    </div>
    {#if replaceOpen}
      <div class="cl-row">
        <Field size="sm" class="cl-search" placeholder="Remplacer par" aria-label="Texte de remplacement" bind:value={replacement} />
        <Button size="sm" variant="secondary" disabled={!query || matches === 0} title={query ? `${matches} réplique${matches > 1 ? "s" : ""} concernée${matches > 1 ? "s" : ""}` : "Saisissez d'abord le texte à rechercher"} onclick={() => report(sync.replaceAll(query, replacement, caseSensitive))}>Tout remplacer</Button>
      </div>
      <div class="cl-row cl-sub">
        <Switch checked={caseSensitive} onchange={(v: boolean) => (caseSensitive = v)} label="Respecter la casse" />
        <span>Respecter la casse</span>
        <span class="cl-gap"></span>
        <span aria-live="polite">{query ? `${matches} réplique${matches > 1 ? "s" : ""}` : ""}</span>
      </div>
    {/if}
    <div class="cl-row">
      <Button size="sm" variant="secondary" title="Nouvelle réplique de 2 s à la position de lecture" onclick={() => { message = sync.insertCueAtPlayhead(); }}><Plus class="ico" aria-hidden="true" />Nouvelle ici</Button>
      <Flyout label="Nettoyer le sous-titre" bind:open={cleanOpen} variant="ghost" width={300}>
        {#snippet trigger()}Nettoyer<ChevronDown class="ico" aria-hidden="true" />{/snippet}
        <div class="cl-menu">
          <Button size="sm" variant="ghost" class="cl-item" onclick={() => { report(sync.removeSdh()); cleanOpen = false; }}>
            <span class="cl-item-lbl">Retirer les indications SDH</span><span class="cl-item-sub">[musique], (rires), ♪, « NOM : »…</span>
          </Button>
          <Button size="sm" variant="ghost" class="cl-item" onclick={() => { report(sync.stripTags()); cleanOpen = false; }}>
            <span class="cl-item-lbl">Retirer les balises</span><span class="cl-item-sub">{"<i>, <font>, {\\an8}…"}</span>
          </Button>
          <Button size="sm" variant="ghost" class="cl-item" onclick={() => { report(sync.fixDurations()); cleanOpen = false; }}>
            <span class="cl-item-lbl">Corriger chevauchements et durées</span><span class="cl-item-sub">Durée portée à {MIN_CUE_MS / 1000} s au moins, sans empiéter</span>
          </Button>
        </div>
      </Flyout>
      <Flyout label="Style des sous-titres" variant="ghost" width={380}>
        {#snippet trigger()}Style<ChevronDown class="ico" aria-hidden="true" />{/snippet}
        <StyleEditor {sync} {mp4} />
        {#if !sync.styled}
          <div class="cl-preview">
            <h3 class="cl-h">Aperçu à l'écran</h3>
            <PreviewDisplay display={sync.display} onchange={(p) => sync.setDisplay(p)} />
          </div>
        {/if}
      </Flyout>
      <span class="cl-gap"></span>
      <Button size="sm" variant="ghost" aria-label="Annuler la modification" title="Annuler (Ctrl+Z)" disabled={!sync.canUndo} onclick={() => { sync.undo(); message = null; result = null; }}><Undo2 class="ico" aria-hidden="true" /></Button>
      <Button size="sm" variant="ghost" aria-label="Rétablir la modification" title="Rétablir (Ctrl+Y)" disabled={!sync.canRedo} onclick={() => { sync.redo(); message = null; result = null; }}><Redo2 class="ico" aria-hidden="true" /></Button>
    </div>
    {#if result || message}<p class="cl-result" aria-live="polite">{message ?? result}</p>{/if}
  </div>

  <div class="cl-list" bind:this={el} bind:clientHeight={viewH} onscroll={(e) => (scrollTop = e.currentTarget.scrollTop)}>
    {#if rows.length === 0}
      <p class="cl-empty">{query ? "Aucune réplique ne correspond." : "Aucune réplique."}</p>
    {:else}
      <div style:height="{win.padTop}px" aria-hidden="true"></div>
      {#each visible as r (r.index)}
        {@const selected = r.index === sync.selectedCueIndex}
        <div
          class="cl-cue"
          class:cl-cue--active={r.index === sync.activeIndex}
          class:cl-cue--open={selected}
          role="button"
          tabindex={r.index === focusIndex ? 0 : -1}
          aria-expanded={selected}
          data-cue={r.index}
          title={`${cueLine(r.cue.text)}\nClic : aller à la réplique · Maj + clic : l'ouvrir sans bouger l'image`}
          onclick={(e) => pick(r.index, e.shiftKey)}
          onkeydown={(e) => rowKey(e, r.pos, r.index)}
          oncontextmenu={(e) => openCtx(e, r.index)}
        >
          <span class="cl-n">{r.index + 1}</span>
          <span class="cl-ts">{ts(r.cue.startMs)}</span>
          <span class="cl-txt">{cueLine(r.cue.text)}</span>
        </div>
        {#if selected}
          <div class="cl-editor" bind:offsetHeight={editorH} bind:this={editorEl} role="group" aria-label={`Édition de la réplique ${r.index + 1}`}>
            <CueEditor {sync} inline onclose={close} />
          </div>
        {/if}
      {/each}
      <div style:height="{win.padBottom}px" aria-hidden="true"></div>
    {/if}
  </div>

  <div class="cl-foot">
    <span>{query ? `${rows.length} / ${sync.currentTrack.cues.length} répliques` : `${sync.currentTrack.cues.length} répliques`}</span>
    {#if sync.edited}
      <span class="cl-gap"></span>
      <span class="cl-edited">Modifié</span>
      <Button size="sm" variant="ghost" title="Revenir aux répliques du fichier (annulable)" onclick={() => { sync.discardEdits(); message = null; result = null; }}>Revenir au fichier</Button>
    {/if}
  </div>
</div>

{#if ctx && ctxCue}
  {@const i = ctx.index}
  {@const last = i + 1 >= sync.currentTrack.cues.length}
  <Menu x={ctx.x} y={ctx.y} label="Réplique {i + 1}" class="ctx-menu" onclose={() => (ctx = null)}>
    <div class="ctx-filename"><span class="truncate" title={ctxCue.text}>{cueLine(ctxCue.text) || "(réplique vide)"}</span></div>
    <div class="ctx-detect-info">Réplique {i + 1} · {ts(ctxCue.startMs)} → {ts(ctxCue.endMs)}</div>
    <MenuSeparator />
    <MenuItem onclick={() => ctxAct((n) => pick(n, false))}><Play class="ico-sm shrink-0" /> Aller à la réplique</MenuItem>
    <MenuItem title="Décale tout le sous-titre pour que cette réplique commence à l'image affichée" onclick={() => ctxAct(() => sync.syncOnSelectedCue())}>
      <Crosshair class="ico-sm shrink-0" /> Caler tout le sous-titre ici
    </MenuItem>
    <MenuSeparator />
    <MenuItem title="Image affichée : {ts(sync.currentTimeMs)}" onclick={() => ctxAct((n) => sync.setCueTimes(n, sync.currentTimeMs))}>
      <ArrowLeftToLine class="ico-sm shrink-0" /> Début à l'image affichée
    </MenuItem>
    <MenuItem title="Image affichée : {ts(sync.currentTimeMs)}" onclick={() => ctxAct((n) => sync.setCueTimes(n, undefined, sync.currentTimeMs))}>
      <ArrowRightToLine class="ico-sm shrink-0" /> Fin à l'image affichée
    </MenuItem>
    <MenuItem disabled={!playheadInside} note={playheadInside ? undefined : "Image hors de la réplique"}
      onclick={() => ctxAct(() => sync.splitSelectedAtPlayhead())}>
      <Scissors class="ico-sm shrink-0" /> Couper à l'image affichée
    </MenuItem>
    <MenuItem disabled={last} note={last ? "Dernière réplique" : undefined} onclick={() => ctxAct(() => sync.mergeSelectedWithNext())}>
      <Merge class="ico-sm shrink-0" /> Fusionner avec la suivante
    </MenuItem>
    <MenuSeparator />
    <MenuItem onclick={() => ctxAct((n) => void copyText(n))}><Copy class="ico-sm shrink-0" /> Copier le texte</MenuItem>
    <MenuSeparator />
    <MenuItem danger title="Annulable (Ctrl+Z)" onclick={() => ctxAct(() => sync.deleteSelected())}><Trash2 class="ico-sm shrink-0" /> Supprimer</MenuItem>
  </Menu>
{/if}

<style>
  .cl { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
  .cl-tools { flex: none; display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3) var(--sp-4); border-bottom: 1px solid var(--color-border); }
  .cl-row { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .cl-row :global(input.cl-search) { flex: 1 1 0; min-width: 0; }
  .cl-row :global(.btn) { gap: var(--sp-2); }
  .cl-sub { gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .cl-gap { flex: 1 1 0; }
  .cl-result { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }

  .cl-menu { display: flex; flex-direction: column; margin: calc(-1 * var(--sp-3)); }
  .cl-menu :global(.btn.cl-item) { height: auto; justify-content: flex-start; align-items: flex-start; flex-direction: column; gap: 0; padding: var(--sp-3) var(--sp-4); text-align: left; font-weight: 400; }
  .cl-item-lbl { font-size: var(--fs-sm); color: var(--color-text); }
  .cl-item-sub { font-size: var(--fs-xs); color: var(--color-subtext); }
  .cl-preview { display: flex; flex-direction: column; gap: var(--sp-3); padding-top: var(--sp-4); border-top: 1px solid var(--color-border); }
  .cl-h { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }

  .cl-list { flex: 1 1 0; min-height: 0; overflow-y: auto; background: var(--color-layer-0); }
  .cl-cue {
    display: grid; grid-template-columns: 2.5rem 6.5rem minmax(0, 1fr); align-items: center; gap: var(--sp-3);
    height: 28px; padding: 0 var(--sp-4); border-bottom: 1px solid var(--row-line); font-size: var(--fs-sm);
  }
  .cl-cue:hover { background: var(--row-hover); }
  .cl-cue:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
  .cl-cue--active { background: var(--row-selected); }
  .cl-cue--open { background: var(--row-selected); box-shadow: var(--sh-row-bar-strong); border-bottom-color: transparent; }
  .cl-n { font-size: var(--fs-xs); color: var(--color-subtext2); font-variant-numeric: tabular-nums; text-align: right; }
  .cl-ts { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .cl-txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .cl-cue--open .cl-txt { font-weight: 600; }
  .cl-empty { margin: 0; padding: var(--sp-5); font-size: var(--fs-sm); color: var(--color-subtext); }

  .cl-foot { flex: none; display: flex; align-items: center; gap: var(--sp-3); min-height: var(--ctl-h-md); padding: 0 var(--sp-4); border-top: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .cl-edited { color: var(--color-warning); }
</style>
