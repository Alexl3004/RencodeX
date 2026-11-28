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
  · « Éditer avec la vidéo » ouvre le Studio, onglet Chapitres (StudioChaptersView) : poser / caler les chapitres sur l'image.
  · Import / export : reportés (bouton désactivé, « À venir »).
  · Multi (≥ 2 cibles, lot C3) : LECTURE SEULE, un ChapitreGroup par fichier (même architecture que la
    vue multi de Pistes : Set de groupes basculés, repliés d'office au-delà de 3 fichiers, « Éditer » →
    `inspector.focusSingle`), résumé « N fichiers · M chapitres · K sans chapitre » + Tout déplier / replier.
-->
<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { Plus, RotateCcw, Trash2, Merge, ChevronsUpDown, ChevronsDownUp, Film, Pencil, Clock, ListPlus, Scissors, Video } from "@lucide/svelte";
  import { Button, Field, Menu, MenuItem, MenuSeparator, Note } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { openStudio } from "#lib/sync/openStudio";
  import ChapitreGroup from "./ChapitreGroup.svelte";
  import ConfigSection from "./ConfigSection.svelte";
  import { aggregateChapters, chaptersSummary, formatFileChapters } from "#lib/inspector/chaptersModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import {
    addChapter, chapterLabel, effectiveChapters, formatTimecodeMs, hasChapterEdits, mergeWithNext,
    parseTimecode, removeChapter, renameChapter, shiftChapterStart,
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
  <div class="flex flex-col" bind:clientWidth={multiWidth}>
    {#snippet foldActions()}
      <Button size="sm" variant="ghost" title="Tout déplier" aria-label="Tout déplier" onclick={() => setAllGroups(true)}>
        <ChevronsUpDown class="ico" aria-hidden="true" />{#if !compact}Tout déplier{/if}
      </Button>
      <Button size="sm" variant="ghost" title="Tout replier" aria-label="Tout replier" onclick={() => setAllGroups(false)}>
        <ChevronsDownUp class="ico" aria-hidden="true" />{#if !compact}Tout replier{/if}
      </Button>
    {/snippet}
    <ConfigSection title="Chapitres" aside={chaptersSummary(multiAgg)} actions={foldActions} flush>
    {#each entries as e (e.file.path)}
      <ChapitreGroup
        file={e.file}
        chapters={formatFileChapters(e.chapters)}
        expanded={groupOpen(e.file.path)}
        onToggle={() => toggleGroup(e.file.path)}
        onEditFile={() => inspector.focusSingle(e.file.path)}
      />
    {/each}
    </ConfigSection>
  </div>
{:else if ghost}
  <!-- Même structure que le mono : verdict · liste · actions. Rien d'actif. -->
  <div class="flex flex-col">
    <ConfigSection title="Chapitres" aside="—" flush>
    <ol class="m-0 flex list-none flex-col p-0">
      <li class="crow flex items-center gap-2 text-body">
        <span class="w-5 shrink-0 text-right text-subtext2 text-meta tabular-nums">—</span>
        <span class="text-subtext2">—</span>
        <span class="flex min-w-0 flex-1 text-subtext2">—</span>
      </li>
    </ol>
    <div class="cact">
      <Button size="sm" variant="secondary" disabled><Plus class="ico" /> Ajouter</Button>
      <Button size="sm" variant="ghost" disabled><RotateCcw class="ico" /> Recharger depuis la source</Button>
    </div>
    </ConfigSection>
  </div>
{:else if !file}
  <div class="flex h-full items-center justify-center p-4">
    <p class="text-subtext text-meta">Fichier non chargé</p>
  </div>
{:else}
  <div class="cwrap flex flex-col">
    <!-- 1. Titre + résumé : nombre, durée du fichier, liste d'origine ou éditée -->
    <ConfigSection title="Chapitres" flush
      aside={[String(rows.length), file.duration_secs > 0 ? formatTimecodeMs(file.duration_secs) : null, edited ? "liste éditée" : "liste d'origine"].filter(Boolean).join(" · ")}>

    <!-- 2. Contenu : la liste -->
    {#if rows.length === 0}
      <p class="m-0 py-6 text-center text-subtext text-body">Aucun chapitre</p>
    {:else}
      <ol class="clist">
        {#each rows as c, i (`${i}|${c.start_secs}|${c.title}`)}
          <li class="crow" oncontextmenu={(e) => openCtx(e, i)}>
            <span class="cnum">{i + 1}</span>
            <Field size="md" mono class="ctime" id={fieldId("time", i)} disabled={!editable}
              value={formatTimecodeMs(c.start_secs, true)} spellcheck="false" aria-label="Début du chapitre {i + 1}"
              title="Début (1:02:03 ou 1:02:03.250) — Entrée pour valider"
              onkeydown={(e: KeyboardEvent) => fieldKeys(e, formatTimecodeMs(c.start_secs, true))}
              onchange={(e: Event) => commitTime(i, e.currentTarget as HTMLInputElement)} />
            <Field size="md" class="ctitle" id={fieldId("title", i)} disabled={!editable}
              value={c.title} placeholder={chapterLabel("", i)} spellcheck="false" aria-label="Titre du chapitre {i + 1}"
              onkeydown={(e: KeyboardEvent) => fieldKeys(e, c.title)}
              onchange={(e: Event) => commitTitle(i, e.currentTarget as HTMLInputElement)} />
            {#if editable}
              <span class="ctools">
                <Button size="sm" variant="ghost" onclick={() => void insertAfter(i)}
                  aria-label="Couper le chapitre {i + 1} en deux" title="Couper ce chapitre en deux, au milieu"><Scissors class="ico" /></Button>
                {#if i + 1 < rows.length}
                  <Button size="sm" variant="ghost" onclick={() => write(mergeWithNext(rows, i, file.duration_secs))}
                    aria-label="Fusionner le chapitre {i + 1} avec le suivant"
                    title="Fusionner avec le chapitre suivant (garde ce début et ce titre)"><Merge class="ico" /></Button>
                {/if}
                <Button size="sm" variant="ghost" onclick={() => remove(i)}
                  aria-label="Supprimer le chapitre {i + 1}" title="Supprimer ce chapitre (le précédent absorbe sa durée)"><Trash2 class="ico" /></Button>
              </span>
            {/if}
          </li>
        {/each}
      </ol>
    {/if}

    <!-- 3. États -->
    {#if confirmReload}
      <div class="flex flex-wrap items-center gap-2 border-b border-border raise px-3 py-2" role="alertdialog" aria-label="Confirmer le rechargement">
        <span class="min-w-0 flex-1 text-text text-meta">Abandonner les modifications et revenir aux chapitres du fichier ?</span>
        <Button size="sm" variant="danger" onclick={reload}>Recharger</Button>
        <Button size="sm" variant="secondary" onclick={() => (confirmReload = false)}>Annuler</Button>
      </div>
    {/if}
    {#if undoHint}
      <div class="flex items-center gap-2 border-b border-border raise px-3 py-2" role="status">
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
    <div class="cact cact--main">
      <Button size="md" variant="secondary" disabled={!editable} onclick={add} title="Ajouter un chapitre à la fin (+ 5 min)">
        <Plus class="ico" /> Ajouter
      </Button>
      <Button
        size="md"
        variant="secondary"
        disabled={!editable}
        onclick={() => openStudio(file, "chapters")}
        title="Voir et éditer les chapitres sur la vidéo, dans le Studio"
      >
        <Video class="ico" /> Voir dans le Studio
      </Button>
    </div>
    <div class="cact">
      <Button
        size="md"
        variant="ghost"
        class="creload"
        disabled={!editable || !edited || confirmReload}
        onclick={() => (confirmReload = true)}
        title="Revenir aux chapitres du fichier source"
      >
        <RotateCcw class="ico" /> Recharger depuis la source
      </Button>
    </div>
    {#if editable && rows.length > 0}
      <p class="chelp">Entrée valide un champ · Ctrl+Z annule · les durées se recalculent seules.</p>
    {/if}
    </ConfigSection>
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
  /* Bandeaux (confirmation, statut) : un cran au-dessus du fond des onglets (voir --inspector-raise). */
  .raise { background: var(--inspector-raise); }
  .cact { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); padding: var(--sp-3) var(--sp-6) 0; }
  .cact--main { padding-top: var(--sp-5); }
  /* Résumé de la liste calé à droite du titre (maquette). */
  .cwrap :global(.caside) { margin-left: auto; }
  .cact :global(.creload) { margin-left: calc(-1 * var(--sp-3)); font-weight: 400; color: var(--color-subtext); }
  /* Liste (maquette L2-14) : n°, champ de début (mono), champ de titre ; outils de la ligne au survol / focus. */
  .clist { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; }
  .crow { display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-2) var(--sp-6); }
  .crow:hover, .crow:focus-within { background: var(--row-hover); }
  .cnum { flex: 0 0 var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .crow :global(.ctime) { flex: 0 0 7rem; width: 7rem; }
  .crow :global(.ctitle) { flex: 1 1 0; min-width: 0; }
  /* Outils au survol / focus : le champ de titre leur cède la place (maquette). */
  .ctools { display: none; flex-shrink: 0; align-items: center; }
  .crow:hover .ctools, .crow:focus-within .ctools { display: flex; }
  .chelp { margin: 0; padding: var(--sp-6) var(--sp-6) var(--sp-2); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
</style>
