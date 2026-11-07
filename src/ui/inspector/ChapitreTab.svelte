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
  · « Éditer avec la vidéo » ouvre `ChapterEditorModal` (fenêtre non modale) : poser / caler les chapitres sur l'image affichée.
  · Import / export : reportés (bouton désactivé, « À venir »).
  · Multi (≥ 2 cibles, lot C3) : LECTURE SEULE, un ChapitreGroup par fichier (même architecture que la
    vue multi de Pistes : Set de groupes basculés, repliés d'office au-delà de 3 fichiers, « Éditer » →
    `inspector.focusSingle`), résumé « N fichiers · M chapitres · K sans chapitre » + Tout déplier / replier.
-->
<script lang="ts">
  import { onDestroy } from "svelte";
  import { Plus, RotateCcw, Trash2, Merge, ChevronsUpDown, ChevronsDownUp, Film } from "@lucide/svelte";
  import { Badge, Button, Note } from "#components/base";
  import ChapterTimeEdit from "#components/fileTable/ChapterTimeEdit.svelte";
  import ChapterTitleEdit from "#components/fileTable/ChapterTitleEdit.svelte";
  import ChapterEditorModal from "#components/modals/ChapterEditorModal.svelte";
  import ChapitreGroup from "./ChapitreGroup.svelte";
  import VerdictStrip from "./VerdictStrip.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import { aggregateChapters, chaptersSummary, formatFileChapters } from "#lib/inspector/chaptersModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import {
    addChapter, chapterLabel, effectiveChapters, formatTimecodeMs, hasChapterEdits, mergeWithNext,
    removeChapter, renameChapter, shiftChapterStart,
  } from "#lib/stores/encoding/chapterEdits";
  import { lockedNote } from "#lib/inspector/liveModel";

  // `ghost` : aucune cible → même structure que le mono (verdict, liste, actions) : valeurs « — », boutons désactivés.
  let { ghost = false }: { ghost?: boolean } = $props();

  /** Pas de l'ajout rapide : début du nouveau chapitre = début du dernier + 5 min. */
  const ADD_STEP_SECS = 300;
  const UNDO_LABEL = "Modification des chapitres";
  const UNDO_HINT_MS = 8000;
  /** Au-delà de ce nombre de fichiers, les groupes de la vue multi sont repliés d'office. */
  const OPEN_BY_DEFAULT_MAX = 3;

  const multi = $derived(inspector.targets.length > 1);
  const path = $derived(inspector.targets[0] ?? null);
  const file = $derived(path ? (encoder.files.find((f) => f.path === path) ?? null) : null);

  const rows = $derived(file ? effectiveChapters(file) : []);
  const edited = $derived(file ? hasChapterEdits(file) : false);
  /** Même condition que le store (`setFileChapters` refuse hors « prêt »). */
  const editable = $derived(file?.status === "ready");
  const chaptersKept = $derived(file ? encoder.settingsFor(file.preset_id).chaptersMode !== "remove" : true);

  /** Fichier dont l'éditeur vidéo est ouvert (fenêtre non modale : elle reste sur ce fichier si l'on change de sélection). */
  let editorPath = $state<string | null>(null);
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

  // ── Multi (lecture seule) ──
  const entries = $derived.by(() => {
    if (!multi) return [];
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.flatMap((p) => {
      const f = byPath.get(p);
      return f ? [{ file: f, chapters: effectiveChapters(f) }] : [];
    });
  });
  const multiAgg = $derived(aggregateChapters(entries));

  /** Groupes dont l'état diffère du défaut (même mécanisme que PistesTab). */
  let toggledGroups = $state<Set<string>>(new Set());
  let lastKey = "";
  $effect(() => {
    const k = inspector.targets.join("\u0000");
    if (k === lastKey) return;
    lastKey = k;
    toggledGroups = new Set();
  });
  const groupsOpenByDefault = $derived(inspector.targets.length <= OPEN_BY_DEFAULT_MAX);
  const groupOpen = (p: string) => groupsOpenByDefault !== toggledGroups.has(p);
  function toggleGroup(p: string) {
    const next = new Set(toggledGroups);
    if (!next.delete(p)) next.add(p);
    toggledGroups = next;
  }
  const setAllGroups = (openAll: boolean) =>
    (toggledGroups = openAll === groupsOpenByDefault ? new Set() : new Set(inspector.targets));

  let multiWidth = $state(0);
  const compact = $derived(multiWidth > 0 && multiWidth < 340);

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
  <div class="flex flex-col" bind:clientWidth={multiWidth}>
    <header class="ibar">
      <span class="min-w-0 truncate text-subtext text-meta" title={chaptersSummary(multiAgg)}>{chaptersSummary(multiAgg)}</span>
      <span class="flex shrink-0 items-center gap-1">
        <Button size="sm" variant="ghost" title="Tout déplier" aria-label="Tout déplier" onclick={() => setAllGroups(true)}>
          <ChevronsUpDown size={14} aria-hidden="true" />{#if !compact}Tout déplier{/if}
        </Button>
        <Button size="sm" variant="ghost" title="Tout replier" aria-label="Tout replier" onclick={() => setAllGroups(false)}>
          <ChevronsDownUp size={14} aria-hidden="true" />{#if !compact}Tout replier{/if}
        </Button>
      </span>
    </header>
    {#each entries as e (e.file.path)}
      <ChapitreGroup
        file={e.file}
        chapters={formatFileChapters(e.chapters)}
        expanded={groupOpen(e.file.path)}
        onToggle={() => toggleGroup(e.file.path)}
        onEditFile={() => inspector.focusSingle(e.file.path)}
      />
    {/each}
  </div>
{:else if ghost}
  <!-- Même structure que le mono : verdict · liste · actions. Rien d'actif. -->
  <div class="flex flex-col">
    <VerdictStrip items={[
      { label: "Chapitres", value: "—", tone: "muted" },
      { label: "Durée", value: "—", tone: "muted" },
      { label: "Liste", value: "—", tone: "muted" },
    ]} />
    <ol class="m-0 flex list-none flex-col p-0">
      <li class="crow flex items-center gap-2 text-body">
        <span class="w-5 shrink-0 text-right text-subtext2 text-meta tabular-nums">—</span>
        <span class="text-subtext2">—</span>
        <span class="flex min-w-0 flex-1 text-subtext2">—</span>
      </li>
    </ol>
    <div class="cact">
      <Button size="sm" variant="secondary" disabled><Plus class="w-3 h-3" /> Ajouter</Button>
      <Button size="sm" variant="ghost" disabled><RotateCcw class="w-3 h-3" /> Recharger depuis la source</Button>
    </div>
  </div>
{:else if !file}
  <div class="flex h-full items-center justify-center p-4">
    <p class="text-subtext text-meta">Fichier non chargé</p>
  </div>
{:else}
  <div class="flex flex-col">
    <!-- 1. Verdict -->
    <VerdictStrip items={[
      { label: "Chapitres", value: String(rows.length), tone: rows.length === 0 ? "muted" : "default" },
      { label: "Durée", value: file.duration_secs > 0 ? formatTimecodeMs(file.duration_secs) : "—", tone: file.duration_secs > 0 ? "default" : "muted" },
      { label: "Liste", value: edited ? "Éditée" : "D'origine", tone: edited ? "default" : "muted" },
    ]} />

    <!-- 2. Contenu : la liste -->
    {#if rows.length === 0}
      <p class="m-0 py-6 text-center text-subtext text-body">Aucun chapitre</p>
    {:else}
      <ol class="m-0 flex list-none flex-col p-0">
        {#each rows as c, i (i)}
          <li class="group crow flex items-center gap-2 text-body">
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
    {/if}

    <!-- 3. États -->
    {#if confirmReload}
      <div class="flex flex-wrap items-center gap-2 border-b border-border bg-panel px-3 py-2" role="alertdialog" aria-label="Confirmer le rechargement">
        <span class="min-w-0 flex-1 text-text text-meta">Abandonner les modifications et revenir aux chapitres du fichier ?</span>
        <Button size="sm" variant="danger" onclick={reload}>Recharger</Button>
        <Button size="sm" variant="secondary" onclick={() => (confirmReload = false)}>Annuler</Button>
      </div>
    {/if}
    {#if undoHint}
      <div class="flex items-center gap-2 border-b border-border bg-panel px-3 py-2" role="status">
        <span class="min-w-0 flex-1 text-text text-meta">Chapitre supprimé</span>
        <Button size="sm" variant="secondary" onclick={undoRemove}>Annuler</Button>
      </div>
    {/if}
    {#if !editable || !chaptersKept}
      <div class="flex flex-col gap-2 border-b border-border px-3 py-2">
        {#if !editable}
          <Note>{lockedNote(file.status) ?? "Chapitres en lecture seule : le fichier n'est pas à l'état « prêt »."}</Note>
        {/if}
        {#if !chaptersKept}
          <Note tone="warn">Les chapitres seront supprimés de la sortie : l'édition est ignorée.</Note>
        {/if}
      </div>
    {/if}

    <!-- 4. Actions -->
    <div class="cact">
      <Button size="sm" variant="secondary" disabled={!editable} onclick={add} title="Ajouter un chapitre à la fin (+ 5 min)">
        <Plus class="w-3 h-3" /> Ajouter
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={!editable}
        onclick={() => (editorPath = file.path)}
        title="Placer les chapitres en regardant la vidéo (image par image)"
      >
        <Film class="ico" /> Éditer avec la vidéo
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
    </div>

    <!-- 5. Aide, repliée -->
    {#if editable && rows.length > 0}
      <DetailsFold title="Astuces d'édition">
        <p class="m-0 px-3 py-2 text-subtext text-meta">Double-clic sur un titre pour le renommer, sur un timecode pour décaler le début.</p>
      </DetailsFold>
    {/if}
  </div>
{/if}

{#if editorPath}
  <ChapterEditorModal path={editorPath} onclose={() => (editorPath = null)} />
{/if}

<style>
  /* Barre d'en-tête : même gabarit que les onglets Infos / Commande / Pistes. */
  .ibar {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4);
    padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border);
  }
  .cact { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); }
  /* Lignes de chapitre : filet fin entre chaque ligne, comme les lignes de l'onglet Infos. */
  .crow { padding: var(--sp-3) var(--sp-5); border-bottom: 1px solid var(--row-line); }
</style>
