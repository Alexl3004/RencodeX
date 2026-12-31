<!--
  ChapitreTab — rubrique « Chapitres » d'Avancé.
  Un fichier : les chapitres effectifs (édités, sinon ceux de la source), début et titre modifiables sur place ; couper, fusionner et
  supprimer sont dans le « ••• » de chaque ligne (et au clic droit). Écritures : `encoder.setFileChapters` (Ctrl+Z inclus) et les
  fonctions pures de `chapterEdits.ts`. Pas de réordonnancement : les chapitres suivent leur heure de début.
  Suppression sans confirmation, avec « Annuler » pendant 8 s ; « Revenir à l'origine » demande confirmation sur place.
  « Voir dans le Studio » : poser les chapitres sur l'image. Plusieurs fichiers : une ligne chacun, un clic l'ouvre seul.
-->
<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { Trash2, Merge, Film, Pencil, Clock, ListPlus } from "@lucide/svelte";
  import { Button, Field, Menu, MenuItem, MenuSeparator, Note } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { openStudio } from "#lib/sync/openStudio";
  import FileLines from "./FileLines.svelte";
  import MoreMenu from "./MoreMenu.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import {
    addChapter, chapterLabel, effectiveChapters, formatTimecodeMs, hasChapterEdits, mergeWithNext,
    parseTimecode, removeChapter, renameChapter, shiftChapterStart,
  } from "#lib/stores/encoding/chapterEdits";
  import { lockedNote } from "#lib/inspector/liveModel";

  /** Pas de l'ajout rapide : début du nouveau chapitre = début du dernier + 5 min. */
  const ADD_STEP_SECS = 300;
  const UNDO_LABEL = "Modification des chapitres";
  const UNDO_HINT_MS = 8000;

  const multi = $derived(inspector.targets.length > 1);
  const path = $derived(inspector.targets[0] ?? null);
  const file = $derived(path ? (encoder.files.find((f) => f.path === path) ?? null) : null);

  const rows = $derived(file ? effectiveChapters(file) : []);
  const edited = $derived(file ? hasChapterEdits(file) : false);
  /** Même condition que le store (`setFileChapters` refuse hors « prêt »). */
  const editable = $derived(file?.status === "ready");
  const chaptersKept = $derived(file ? encoder.fileSettings(file).chaptersMode !== "remove" : true);

  /** Fichier dont l'éditeur vidéo est ouvert (fenêtre non modale : elle reste sur ce fichier si l'on change de sélection). */
  let confirmReload = $state(false);
  let undoHint = $state(false);
  let undoTimer: ReturnType<typeof setTimeout> | undefined;

  // Confirmation / bandeau d'annulation : propres au fichier affiché.
  let lastPath: string | null = null;
  $effect(() => {
    const p = path;
    if (p === lastPath) return;
    lastPath = p;
    confirmReload = false;
    hideUndo();
  });
  onDestroy(() => clearTimeout(undoTimer));

  // ── Plusieurs fichiers : une ligne chacun ──
  const lines = $derived.by(() => {
    if (!multi) return [];
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.flatMap((p) => {
      const f = byPath.get(p);
      if (!f) return [];
      const n = effectiveChapters(f).length;
      return [{ path: p, name: f.filename, value: n === 0 ? "aucun" : `${n} chapitre${n > 1 ? "s" : ""}` }];
    });
  });

  function hideUndo() {
    clearTimeout(undoTimer);
    undoHint = false;
  }

  const write = (next: Parameters<typeof encoder.setFileChapters>[1]) => {
    if (file) encoder.setFileChapters(file.path, next);
  };

  function add() {
    if (!file || !editable) return;
    const last = rows[rows.length - 1];
    const dur = file.duration_secs;
    let start = last ? last.start_secs + ADD_STEP_SECS : 0;
    // Dernier chapitre trop près de la fin : on coupe la fin restante en deux.
    if (last && dur > 0 && start >= dur) start = (last.start_secs + dur) / 2;
    const next = addChapter(rows, start, "", dur);
    if (!next) {
      encoder.log(`Chapitre non ajouté : aucun début libre à ${formatTimecodeMs(start)} (hors du fichier, déjà pris, ou plafond atteint)`, "warn");
      return;
    }
    write(next);
  }

  function remove(i: number) {
    if (!file) return;
    write(removeChapter(rows, i, file.duration_secs));
    clearTimeout(undoTimer);
    undoHint = true;
    undoTimer = setTimeout(() => (undoHint = false), UNDO_HINT_MS);
  }

  function undoRemove() {
    // Seulement si c'est encore la dernière modification (sinon Ctrl+Z dans l'ordre, voir le journal).
    if (encoder.undoLabel === UNDO_LABEL) encoder.undo();
    else encoder.log("Annulation impossible : d'autres modifications ont eu lieu depuis (Ctrl+Z pour les défaire dans l'ordre)", "warn");
    hideUndo();
  }

  function reload() {
    write(null);
    confirmReload = false;
    hideUndo();
  }

  function shift(i: number, secs: number) {
    if (!file) return;
    const next = shiftChapterStart(rows, i, secs, file.duration_secs);
    if (next) write(next);
    else encoder.log(
      `Chapitre ${i + 1} : début ${formatTimecodeMs(secs)} refusé (il doit rester entre les chapitres voisins et dans la durée du fichier)`,
      "warn",
    );
  }
  // ── Menu contextuel d'une ligne (clic droit, Maj+F10 / touche Menu) ──
  // Mêmes actions que la ligne et les boutons du bas ; « Renommer » et « Modifier le début » ouvrent l'édition en ligne.
  // Maquette L2-14 : début et titre sont des champs toujours visibles ; Entrée ou la perte du focus valide, Échap rétablit.
  const fieldId = (kind: "time" | "title", i: number) => `chap-${kind}-${i}`;
  function focusField(kind: "time" | "title", i: number) {
    const el = document.getElementById(fieldId(kind, i));
    if (el instanceof HTMLInputElement) { el.focus(); el.select(); }
  }
  function fieldKeys(e: KeyboardEvent, original: string) {
    // Évite les raccourcis globaux (flèches, espace, Échap qui fermerait l'inspecteur…).
    e.stopPropagation();
    const el = e.currentTarget as HTMLInputElement;
    if (e.key === "Enter") { e.preventDefault(); el.blur(); }
    else if (e.key === "Escape") { e.preventDefault(); el.value = original; el.blur(); }
  }
  function commitTime(i: number, el: HTMLInputElement) {
    const text = el.value.trim();
    const next = parseTimecode(text);
    const cur = rows[i]?.start_secs ?? 0;
    if (next === null) { badTimecode(text); el.value = formatTimecodeMs(cur, true); return; }
    if (Math.abs(next - cur) >= 0.0005) shift(i, next);
    el.value = formatTimecodeMs(rows[i]?.start_secs ?? cur, true);
  }
  function commitTitle(i: number, el: HTMLInputElement) {
    const next = el.value.trim();
    if (next !== (rows[i]?.title ?? "").trim()) write(renameChapter(rows, i, next));
  }
  let ctx = $state<{ x: number; y: number; i: number } | null>(null);
  function openCtx(e: MouseEvent, i: number) {
    e.preventDefault();
    ctx = { ...menuPoint(e), i };
  }
  /** Lit le chapitre visé AVANT de fermer le menu (les `{@const}` du menu se recalculent une fois `ctx` remis à null). */
  function ctxAct(fn: (i: number) => void) {
    if (!ctx) return;
    const i = ctx.i;
    ctx = null;
    fn(i);
  }
  /** Insère un chapitre au milieu de celui-ci (jusqu'au suivant, ou jusqu'à la fin du fichier), puis ouvre son titre. */
  async function insertAfter(i: number) {
    if (!file || !editable) return;
    const c = rows[i];
    const nextStart = rows[i + 1]?.start_secs ?? (file.duration_secs > 0 ? file.duration_secs : c.start_secs + 2 * ADD_STEP_SECS);
    const start = (c.start_secs + nextStart) / 2;
    const next = addChapter(rows, start, "", file.duration_secs);
    if (!next) {
      encoder.log(`Chapitre non ajouté : aucun début libre à ${formatTimecodeMs(start)} (hors du fichier, déjà pris, ou plafond atteint)`, "warn");
      return;
    }
    write(next);
    await tick();
    focusField("title", i + 1);
  }

  const badTimecode = (text: string) =>
    encoder.log(`Timecode illisible : « ${text} » (format attendu : 1:02:03 ou 1:02:03.250)`, "warn");
</script>

{#if multi}
  <div class="cmulti"><FileLines {lines} /></div>
{:else if file}
  {#if rows.length === 0}
    <p class="cnone">Ce fichier n'a pas de chapitres.</p>
  {:else}
    <ol class="clist">
      {#each rows as c, i (`${i}|${c.start_secs}|${c.title}`)}
        <li class="crow" oncontextmenu={(e) => openCtx(e, i)}>
          <span class="cnum">{i + 1}</span>
          <Field size="md" mono class="ctime" id={fieldId("time", i)} disabled={!editable}
            value={formatTimecodeMs(c.start_secs, true)} spellcheck="false" aria-label="Début du chapitre {i + 1}"
            title="Début (1:02:03 ou 1:02:03.250), Entrée pour valider"
            onkeydown={(e: KeyboardEvent) => fieldKeys(e, formatTimecodeMs(c.start_secs, true))}
            onchange={(e: Event) => commitTime(i, e.currentTarget as HTMLInputElement)} />
          <Field size="md" class="ctitle" id={fieldId("title", i)} disabled={!editable}
            value={c.title} placeholder={chapterLabel("", i)} spellcheck="false" aria-label="Titre du chapitre {i + 1}"
            onkeydown={(e: KeyboardEvent) => fieldKeys(e, c.title)}
            onchange={(e: Event) => commitTitle(i, e.currentTarget as HTMLInputElement)} />
          <MoreMenu label="Actions du chapitre {i + 1}" disabled={!editable} items={[
            { label: "Couper en deux", title: "Ajoute un chapitre au milieu de celui-ci", onclick: () => void insertAfter(i) },
            { label: "Fusionner avec le suivant", title: "Garde ce début et ce titre", disabled: i + 1 >= rows.length, onclick: () => write(mergeWithNext(rows, i, file.duration_secs)) },
            null,
            { label: "Supprimer", danger: true, title: "Le chapitre précédent absorbe sa durée", onclick: () => remove(i) },
          ]} />
        </li>
      {/each}
    </ol>
  {/if}

  {#if confirmReload}
    <div class="cband" role="alertdialog" aria-label="Revenir aux chapitres d'origine">
      <span>Abandonner vos modifications et reprendre les chapitres du fichier ?</span>
      <Button size="sm" variant="danger" onclick={reload}>Revenir à l'origine</Button>
      <Button size="sm" variant="secondary" onclick={() => (confirmReload = false)}>Annuler</Button>
    </div>
  {/if}
  {#if undoHint}
    <div class="cband" role="status"><span>Chapitre supprimé</span><Button size="sm" variant="secondary" onclick={undoRemove}>Annuler</Button></div>
  {/if}
  {#if !editable || !chaptersKept}
    <div class="cnotes">
      {#if !editable}<Note>{lockedNote(file.status) ?? "Chapitres en lecture seule : le fichier n'est pas à l'état « prêt »."}</Note>{/if}
      {#if !chaptersKept}<Note tone="warn">Les chapitres seront retirés du fichier final : ces modifications n'auront pas d'effet.</Note>{/if}
    </div>
  {/if}

  <div class="cact">
    <Button size="md" variant="secondary" disabled={!editable} onclick={add} title="Ajouter un chapitre 5 minutes après le dernier">Ajouter</Button>
    <Button size="md" variant="ghost" disabled={!editable} onclick={() => openStudio(file, "chapters")} title="Poser les chapitres sur l'image">Voir dans le Studio</Button>
    {#if edited}
      <Button size="md" variant="ghost" disabled={!editable || confirmReload} onclick={() => (confirmReload = true)}>Revenir à l'origine</Button>
    {/if}
  </div>
{/if}

{#if ctx && file && rows[ctx.i]}
  {@const i = ctx.i}
  {@const c = rows[i]}
  {@const locked = editable ? undefined : "Lecture seule"}
  <Menu x={ctx.x} y={ctx.y} label="Chapitre {i + 1}" class="ctx-menu" onclose={() => (ctx = null)}>
    <div class="ctx-filename"><span class="truncate" title={c.title || chapterLabel("", i)}>{c.title || chapterLabel("", i)}</span></div>
    <div class="ctx-detect-info">Chapitre {String(i + 1).padStart(2, "0")} · {formatTimecodeMs(c.start_secs)}</div>
    <MenuSeparator />
    <MenuItem disabled={!editable} note={locked} onclick={() => ctxAct((n) => focusField("title", n))}>
      <Pencil class="ico-sm shrink-0" /> Renommer
    </MenuItem>
    <MenuItem disabled={!editable} note={locked} onclick={() => ctxAct((n) => focusField("time", n))}>
      <Clock class="ico-sm shrink-0" /> Modifier le début
    </MenuItem>
    <MenuItem disabled={!editable} note={locked} title="Coupe ce chapitre en deux, au milieu" onclick={() => ctxAct((n) => void insertAfter(n))}>
      <ListPlus class="ico-sm shrink-0" /> Insérer un chapitre après
    </MenuItem>
    <MenuItem disabled={!editable || i + 1 >= rows.length} note={locked ?? (i + 1 >= rows.length ? "Dernier chapitre" : undefined)}
      title="Garde ce début et ce titre" onclick={() => ctxAct((n) => { if (file) write(mergeWithNext(rows, n, file.duration_secs)); })}>
      <Merge class="ico-sm shrink-0" /> Fusionner avec le suivant
    </MenuItem>
    <MenuSeparator />
    <MenuItem disabled={!editable} note={locked} onclick={() => ctxAct(() => { if (file) openStudio(file, "chapters"); })}>
      <Film class="ico-sm shrink-0" /> Voir dans le Studio
    </MenuItem>
    <MenuSeparator />
    <MenuItem danger disabled={!editable} note={locked} title="Le précédent absorbe sa durée (Annuler dans le bandeau ou Ctrl+Z)" onclick={() => ctxAct((n) => remove(n))}>
      <Trash2 class="ico-sm shrink-0" /> Supprimer
    </MenuItem>
  </Menu>
{/if}

<style>
  .cmulti { padding-bottom: var(--sp-4); }
  .cnone { margin: 0; padding: var(--sp-2) var(--sp-6) 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .clist { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; }
  .crow { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-1) var(--sp-4) var(--sp-1) var(--sp-6); }
  .cnum { flex: 0 0 var(--sp-6); font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .crow :global(.ctime) { flex: 0 0 7rem; width: 7rem; }
  .crow :global(.ctitle) { flex: 1 1 0; min-width: 0; }
  /* Confirmation et annulation : un cran au-dessus du fond. */
  .cband { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); margin-top: var(--sp-4); padding: var(--sp-4) var(--sp-6); background: var(--inspector-raise); font-size: var(--fs-xs); color: var(--color-text); }
  .cband span { flex: 1 1 12rem; min-width: 0; }
  .cnotes { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-4) var(--sp-6) 0; }
  .cact { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-3); padding: var(--sp-5) var(--sp-6) var(--sp-6); }
  .cact :global(.btn) { font-weight: 400; }
</style>
