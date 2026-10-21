<!--
  ChapitreTab — onglet « Chapitre » de l'inspecteur (lot B3, mono).
  · Liste des chapitres EFFECTIFS du fichier cible (édités, sinon ceux de la source) : n°, début
    (ChapterTimeEdit), titre (ChapterTitleEdit), « Fusionner ↓ », corbeille (visible au survol / focus).
  · Mêmes écritures et mêmes règles que l'éditeur de TrackPanel : `encoder.setFileChapters` (historique
    Ctrl+Z inclus) + helpers purs de `chapterEdits.ts`. Aucune validation nouvelle.
  · Pas de réordonnancement : les chapitres sont chronologiques (`relinkChapters` trie par début) ;
    déplacer une ligne n'a pas de sens, changer l'heure (double-clic) la replace. TrackPanel n'en propose pas.
  · Suppression : sans modale ; bandeau « Chapitre supprimé · Annuler » (≈ 8 s) en plus de Ctrl+Z.
  · Recharger : confirmation en ligne (pas de modale) ; désactivé tant que rien n'est édité.
  · Import / export : reportés (bouton désactivé, « À venir »).
  · Multi (≥ 2 cibles) : placeholder — la vue agrégée est traitée au lot C.
-->
<script lang="ts">
  import { onDestroy } from "svelte";
  import { Plus, RotateCcw, Trash2, Merge, Ellipsis } from "@lucide/svelte";
  import { Badge, Button, Note } from "$components/base";
  import ChapterTimeEdit from "$components/fileTable/ChapterTimeEdit.svelte";
  import ChapterTitleEdit from "$components/fileTable/ChapterTitleEdit.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { inspector } from "$lib/stores/app/inspector.store.svelte";
  import {
    addChapter, chapterLabel, effectiveChapters, formatTimecodeMs, hasChapterEdits, mergeWithNext,
    removeChapter, renameChapter, shiftChapterStart,
  } from "$lib/stores/encoding/chapterEdits";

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
  const chaptersKept = $derived(file ? encoder.settingsFor(file.preset_id).chaptersMode !== "remove" : true);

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
  const badTimecode = (text: string) =>
    encoder.log(`Timecode illisible : « ${text} » (format attendu : 1:02:03 ou 1:02:03.250)`, "warn");
</script>

{#if multi}
  <div class="flex h-full items-center justify-center p-4">
    <p class="text-subtext text-meta">Vue multi-fichiers — Lot C</p>
  </div>
{:else if !file}
  <div class="flex h-full items-center justify-center p-4">
    <p class="text-subtext text-meta">Fichier non chargé</p>
  </div>
{:else}
  <div class="flex flex-col gap-2 p-3">
    <div class="flex flex-wrap items-center gap-2">
      <span class="text-text text-body">Chapitres</span>
      <Badge tone="muted" pill>{rows.length}</Badge>
      {#if edited}<Badge tone="muted">édités</Badge>{/if}
      <span class="flex-1"></span>
      <Button size="sm" variant="secondary" disabled={!editable} onclick={add} title="Ajouter un chapitre à la fin (+ 5 min)">
        <Plus class="w-3 h-3" /> Ajouter
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={!editable || !edited || confirmReload}
        onclick={() => (confirmReload = true)}
        title="Revenir aux chapitres du fichier source"
      >
        <RotateCcw class="w-3 h-3" /> Recharger depuis la source
      </Button>
      <Button size="sm" variant="ghost" disabled title="À venir" aria-label="Importer / exporter les chapitres (à venir)">
        <Ellipsis class="w-3 h-3" />
      </Button>
    </div>

    {#if confirmReload}
      <div class="flex flex-wrap items-center gap-2 rounded-ctl bg-panel p-2" role="alertdialog" aria-label="Confirmer le rechargement">
        <span class="min-w-0 flex-1 text-text text-meta">Abandonner les modifications et revenir aux chapitres du fichier ?</span>
        <Button size="sm" variant="danger" onclick={reload}>Recharger</Button>
        <Button size="sm" variant="secondary" onclick={() => (confirmReload = false)}>Annuler</Button>
      </div>
    {/if}

    {#if undoHint}
      <div class="flex items-center gap-2 rounded-ctl bg-panel p-2" role="status">
        <span class="min-w-0 flex-1 text-text text-meta">Chapitre supprimé</span>
        <Button size="sm" variant="secondary" onclick={undoRemove}>Annuler</Button>
      </div>
    {/if}

    {#if !editable}
      <Note>Chapitres en lecture seule : le fichier n'est pas à l'état « prêt ».</Note>
    {/if}
    {#if !chaptersKept}
      <Note tone="warn">Les chapitres seront supprimés de la sortie : l'édition est ignorée.</Note>
    {/if}

    {#if rows.length === 0}
      <div class="flex flex-col items-center justify-center gap-2 py-8">
        <p class="text-subtext text-body">Aucun chapitre</p>
        <Button size="sm" variant="secondary" disabled={!editable} onclick={add}>
          <Plus class="w-3 h-3" /> Ajouter
        </Button>
      </div>
    {:else}
      <ol class="flex flex-col gap-1">
        {#each rows as c, i (i)}
          <li class="group flex items-center gap-2 text-body">
            <span class="w-5 shrink-0 text-right text-subtext text-meta tabular-nums">{String(i + 1).padStart(2, "0")}</span>
            <ChapterTimeEdit secs={c.start_secs} {editable} oninvalid={badTimecode} onsave={(t) => shift(i, t)} />
            <span class="flex min-w-0 flex-1">
              <ChapterTitleEdit
                title={c.title}
                placeholder={chapterLabel("", i)}
                {editable}
                onsave={(t) => write(renameChapter(rows, i, t))}
              />
            </span>
            {#if editable}
              <span class="flex shrink-0 items-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                {#if i + 1 < rows.length}
                  <Button
                    size="sm"
                    variant="ghost"
                    onclick={() => write(mergeWithNext(rows, i, file.duration_secs))}
                    aria-label="Fusionner le chapitre {i + 1} avec le suivant"
                    title="Fusionner avec le chapitre suivant (garde ce début et ce titre)"
                  ><Merge class="w-3 h-3" /></Button>
                {/if}
                <Button
                  size="sm"
                  variant="ghost"
                  onclick={() => remove(i)}
                  aria-label="Supprimer le chapitre {i + 1}"
                  title="Supprimer ce chapitre (le précédent absorbe sa durée)"
                ><Trash2 class="w-3 h-3" /></Button>
              </span>
            {/if}
          </li>
        {/each}
      </ol>
      {#if editable}
        <p class="text-subtext text-meta">Double-clic sur un titre pour le renommer, sur un timecode pour décaler le début.</p>
      {/if}
    {/if}
  </div>
{/if}
