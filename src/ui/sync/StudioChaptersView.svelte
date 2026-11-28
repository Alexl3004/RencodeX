<!--
  StudioChaptersView — Studio, onglet Chapitres : voir et éditer les chapitres EN VOYANT l'image (remplace l'ancienne
  fenêtre « Éditer avec la vidéo »).
    · Scène : la vidéo, la barre des chapitres et la frise.
        Barre : « Marquer ici » (M ; Maj + M = marquer et nommer), « Scinder ici » (S), « Caler le début ici »,
        chapitre précédent / suivant (Page préc. / Page suiv.), annuler / rétablir (Ctrl+Z / Ctrl+Y), « Revenir à la
        source ».
        Frise : chapitres en blocs titrés ; le début de chacun se tire ; clic droit = menu (aller, lire le chapitre,
        caler le début ici, scinder ici, nouveau chapitre ici, renommer, fusionner, supprimer).
    · Colonne : réglage fin du chapitre sélectionné (titre, début saisi, ±1 image, ±100 ms, sur la position), liste
      des chapitres (clic = sélectionner et y aller ; clic droit = menu), ajout à un début saisi, décalage de tous.
  Brouillon : « Appliquer » écrit sur le fichier par `encoder.setFileChapters` (mêmes règles que l'onglet Chapitre de
  l'inspecteur) ; « Annuler » l'abandonne ; changer d'onglet le garde. Opérations : helpers purs de
  #lib/stores/encoding/chapterEdits (refus identiques : voisins, début déjà pris, hors du fichier, plafond).
-->
<script module lang="ts">
  import type { ChapterInfo } from "#lib/stores/types";
  const sessions = new Map<string, { draft: ChapterInfo[]; past: ChapterInfo[][]; future: ChapterInfo[][]; resumeMs: number | null }>();
</script>

<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import {
    ArrowLeftToLine, BookmarkPlus, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Crosshair, ListVideo, Merge,
    Pencil, Play, Plus, Redo2, RotateCcw, Scissors, Trash2, Undo2, Ellipsis,
  } from "@lucide/svelte";
  import { Button, Field, Menu, MenuItem, MenuSeparator, Note } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { playerVolume, VOLUME_STEP } from "#lib/stores/app/playerVolume.svelte";
  import { createVideoStore, webViewCanPlay } from "#lib/subtitles/videoStore.svelte";
  import { isEditableTarget, viewKeyTarget } from "#lib/ui/focusZones";
  import type { TimelineTarget } from "#lib/sync/timelineModel";
  import {
    addChapter, chapterLabel, cloneChapters, effectiveChapters, formatTimecodeMs, mergeWithNext, parseSignedTimecode,
    parseTimecode, relinkChapters, removeChapter, renameChapter, sameChapters, shiftAllChapters, shiftChapterStart,
  } from "#lib/stores/encoding/chapterEdits";
  import { chapterIndexAt, nextChapterIndex, previousChapterIndex } from "#lib/inspector/chapterEditorModel";
  import { describeLength } from "#lib/sync/cutModel";
  import type { AppFile } from "#lib/stores/types";
  import SyncShell from "./SyncShell.svelte";
  import StudioPlayer from "./StudioPlayer.svelte";

  let { file, onclose }: { file: AppFile; onclose: () => void } = $props();

  const durationSecs = untrack(() => file.duration_secs);
  const durationMs = Math.round(durationSecs * 1000);
  const frameMs = untrack(() => 1000 / (file.fps && file.fps > 0 ? file.fps : 25));
  const saved = untrack(() => relinkChapters(effectiveChapters(file), durationSecs));
  const source = untrack(() => relinkChapters(file.chapters ?? [], durationSecs));
  const session = untrack(() => sessions.get(file.path) ?? { draft: cloneChapters(saved), past: [], future: [], resumeMs: null });
  sessions.set(untrack(() => file.path), session);

  let draft = $state<ChapterInfo[]>(session.draft);
  let past = $state<ChapterInfo[][]>(session.past);
  let future = $state<ChapterInfo[][]>(session.future);
  $effect(() => {
    session.draft = $state.snapshot(draft) as ChapterInfo[];
    session.past = $state.snapshot(past) as ChapterInfo[][];
    session.future = $state.snapshot(future) as ChapterInfo[][];
  });
  const dirty = $derived(!sameChapters(draft, saved));
  /** Même condition que le store (`setFileChapters` refuse hors « prêt »). */
  const editable = $derived(file.status === "ready");
  const chaptersRemoved = $derived(encoder.settingsFor(file.preset_id).chaptersMode === "remove");

  let sel = $state<number | null>(null);

  /** Nouvelle liste (annulable) ; `focusSecs` sélectionne le chapitre qui commence là (ou qui le contient). */
  function commit(next: ChapterInfo[] | null, refusal: string, focusSecs: number | null = null): boolean {
    if (!editable) { notice.show("Fichier déjà traité ou en cours : chapitres non modifiables."); return false; }
    if (!next) {
      notice.show(refusal);
      encoder.log(refusal, "warn");
      return false;
    }
    if (sameChapters(next, draft)) return true;
    past = [...past.slice(-99), draft];
    future = [];
    draft = next;
    sel = focusSecs === null ? (sel !== null && sel < next.length ? sel : null) : chapterIndexAt(next, focusSecs);
    if (sel !== null && sel < 0) sel = null;
    return true;
  }
  function undo() {
    const prev = past[past.length - 1];
    if (!prev) return;
    future = [draft, ...future];
    past = past.slice(0, -1);
    draft = prev;
    sel = null;
  }
  function redo() {
    const next = future[0];
    if (!next) return;
    past = [...past, draft];
    future = future.slice(1);
    draft = next;
    sel = null;
  }

  // ── Lecteur ──
  const video = createVideoStore();
  let currentTimeMs = $state(0);
  let seekFn: ((ms: number) => void) | null = null;
  const host = {
    get currentTimeMs() { return currentTimeMs; },
    attachPlayback(onSeek: ((ms: number) => void) | null) { seekFn = onSeek; },
    setPlaybackTime(ms: number) { currentTimeMs = ms; },
  };
  const seek = (ms: number) => seekFn?.(Math.min(durationMs, Math.max(0, ms)));
  const videoEl = () => document.querySelector<HTMLVideoElement>(".studio-chapters-view video");
  const nowSecs = () => Math.round(currentTimeMs) / 1000;

  onMount(() => { void video.open(file.path, webViewCanPlay, { audioIndex: 0 }); });
  onDestroy(() => {
    session.resumeMs = currentTimeMs > 0 ? currentTimeMs : null;
    void video.close();
  });

  /** « Lire le chapitre » : de son début à sa fin, puis pause. */
  let stopAt: number | null = null;
  $effect(() => {
    const t = currentTimeMs;
    if (stopAt !== null && t >= stopAt) { stopAt = null; videoEl()?.pause(); }
  });
  function playChapter(i: number) {
    const c = draft[i];
    if (!c) return;
    sel = i;
    stopAt = c.end_secs * 1000;
    seek(c.start_secs * 1000);
    void videoEl()?.play().catch(() => {});
  }

  // ── Dérivés ──
  const current = $derived(chapterIndexAt(draft, currentTimeMs / 1000));
  const focus = $derived(sel !== null && draft[sel] ? sel : current >= 0 ? current : null);
  const bands = $derived(draft.map((c, i) => ({ startMs: c.start_secs * 1000, endMs: c.end_secs * 1000, title: chapterLabel(c.title, i) })));
  const prevIdx = $derived(previousChapterIndex(draft, currentTimeMs / 1000, frameMs / 1000));
  const nextIdx = $derived(nextChapterIndex(draft, currentTimeMs / 1000, frameMs / 1000));
  const tc = (secs: number) => formatTimecodeMs(secs, true);

  // ── Actions ──
  const takenAt = (secs: number) => `Chapitre non ajouté : aucun début libre à ${formatTimecodeMs(secs)} (hors du fichier, déjà pris, ou plafond atteint)`;
  function markAt(secs: number, title = "", name = false) {
    if (commit(addChapter(draft, secs, title, durationSecs), takenAt(secs), secs) && name) void renameFocus();
  }
  function splitAt(secs: number) {
    const i = chapterIndexAt(draft, secs);
    markAt(secs, i >= 0 ? draft[i].title : "");
  }
  function setStart(i: number, secs: number) {
    commit(shiftChapterStart(draft, i, secs, durationSecs),
      `Début refusé : ${formatTimecodeMs(secs)} doit rester entre les débuts des chapitres voisins et dans le fichier`, secs);
  }
  function typedStart(i: number, raw: string) {
    const secs = parseTimecode(raw.trim());
    if (secs === null) { notice.show(`Timecode illisible : « ${raw.trim()} » (format attendu : 1:02:03 ou 1:02:03.250)`); return; }
    setStart(i, secs);
  }
  function rename(i: number, title: string) {
    if (draft[i] && draft[i].title !== title.trim()) commit(renameChapter(draft, i, title.trim()), "", draft[i].start_secs);
  }
  function remove(i: number) { commit(removeChapter(draft, i, durationSecs), ""); sel = null; }
  function mergeNext(i: number) { if (i + 1 < draft.length) commit(mergeWithNext(draft, i, durationSecs), "", draft[i].start_secs); }
  function mergePrev(i: number) { if (i > 0) commit(mergeWithNext(draft, i - 1, durationSecs), "", draft[i - 1].start_secs); }
  function go(i: number | null) {
    if (i === null || i < 0 || !draft[i]) return;
    sel = i;
    seek(draft[i].start_secs * 1000 + 1);
  }
  function revertToSource() {
    commit(cloneChapters(source), "");
    notice.show(source.length ? `Chapitres de la source rétablis (${source.length}).` : "La source n'a pas de chapitre : liste vidée.");
  }

  /** Ouvre la saisie du titre du chapitre sélectionné (Maj + M, « Renommer »). */
  async function renameFocus() {
    await tick();
    const el = document.querySelector<HTMLInputElement>(".studio-chapters-view .ch-title-input");
    el?.focus();
    el?.select();
  }

  // Ajout à un début saisi (vide = position) et décalage de tous.
  let newStart = $state("");
  let newTitle = $state("");
  function addManual() {
    const text = newStart.trim();
    const secs = text === "" ? nowSecs() : parseTimecode(text);
    if (secs === null) { notice.show(`Timecode illisible : « ${text} » (format attendu : 1:02:03 ou 1:02:03.250)`); return; }
    if (!commit(addChapter(draft, secs, newTitle, durationSecs), takenAt(secs), secs)) return;
    newStart = "";
    newTitle = "";
    seek(secs * 1000);
  }
  let shiftText = $state("");
  function shiftAll() {
    const text = shiftText.trim();
    if (!text) return;
    const delta = parseSignedTimecode(text);
    if (delta === null) { notice.show(`Décalage illisible : « ${text} » (exemples : +2.5, -1:30, +0:01:02.250)`); return; }
    if (commit(shiftAllChapters(draft, delta, durationSecs),
      `Décalage ${delta < 0 ? "−" : "+"}${formatTimecodeMs(Math.abs(delta))} refusé : au moins un chapitre sortirait du fichier`)) shiftText = "";
  }

  function apply() {
    if (!encoder.setFileChapters(file.path, draft)) {
      notice.show("Chapitres non enregistrés : le fichier n'est plus modifiable.");
      return;
    }
    notice.show(sameChapters(draft, source) ? "Chapitres de la source conservés." : `Chapitres enregistrés (${draft.length}).`);
    sessions.delete(file.path);
    onclose();
  }
  async function confirmDiscard(): Promise<boolean> {
    const text = "Abandonner les modifications ? Les chapitres en cours seront perdus.";
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Chapitres", kind: "warning" });
    } catch {
      return window.confirm(text);
    }
  }
  async function cancel() {
    if (dirty && !(await confirmDiscard())) return;
    sessions.delete(file.path);
    onclose();
  }

  // ── Menu d'une ligne ──
  let rowCtx = $state<{ x: number; y: number; index: number } | null>(null);
  function openRowCtx(e: MouseEvent, i: number) {
    e.preventDefault();
    sel = i;
    rowCtx = { ...menuPoint(e), index: i };
  }
  /** Exécute l'action PUIS ferme le menu : l'indice visé se lit dans `rowCtx`, qui disparaît à la fermeture. */
  function rowAct(fn: () => void) {
    try { fn(); } finally { rowCtx = null; }
  }

  // ── Clavier ──
  function togglePlay() {
    const el = videoEl();
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  }
  function onKeydown(e: KeyboardEvent) {
    if (e.altKey || isEditableTarget(e.target)) return;
    const zone = viewKeyTarget(e.target, document.querySelector(".studio-chapters-view"));
    if (!zone.owns) return;
    const k = e.key.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    // Sur la frise (curseur) ou une liste, les flèches et Début / Fin leur appartiennent ; les autres touches restent ici.
    const NAV = ["arrowleft", "arrowright", "arrowup", "arrowdown", "home", "end"];
    if (!ctrl && NAV.includes(k) && (e.target as HTMLElement | null)?.closest?.("[role='slider'], [role='listbox']")) return;
    if ((e.target as HTMLElement | null)?.closest?.("[role='menu']")) return;
    const run: (() => void) | undefined = ctrl
      ? ({ z: e.shiftKey ? redo : undo, y: redo } as Record<string, () => void>)[k]
      : ({
          m: () => markAt(nowSecs(), "", e.shiftKey),
          s: () => splitAt(nowSecs()),
          pageup: () => go(prevIdx),
          pagedown: () => go(nextIdx),
          " ": togglePlay,
          arrowleft: () => seek(currentTimeMs - (e.shiftKey ? frameMs : 5000)),
          arrowright: () => seek(currentTimeMs + (e.shiftKey ? frameMs : 5000)),
          arrowup: () => playerVolume.step(VOLUME_STEP),
          arrowdown: () => playerVolume.step(-VOLUME_STEP),
          f2: () => { if (focus !== null) { sel = focus; void renameFocus(); } },
          delete: () => { if (focus !== null) remove(focus); },
          escape: () => { if (sel !== null) sel = null; else onclose(); },
        } as Record<string, () => void>)[k];
    if (!run) return;
    if (k === " " && (e.target as HTMLElement | null)?.closest?.("button, [role='tab'], [role='switch']")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    run();
  }
  onMount(() => {
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });
</script>

<SyncShell title="Chapitres" {file} icon={ListVideo} class="studio-chapters-view" {onclose}>
  {#snippet actions()}
    <Button size="md" variant="ghost" onclick={() => void cancel()}>Annuler</Button>
    <Button size="md" variant="primary" disabled={!dirty || !editable} onclick={apply} title="Écrire les chapitres sur le fichier (appliqués à l'encodage)">Appliquer</Button>
  {/snippet}

  <StudioPlayer
    {host}
    {video}
    path={file.path}
    resumeMs={session.resumeMs}
    startAtMs={0}
    {durationMs}
    fps={file.fps}
    badge={current >= 0 ? chapterLabel(draft[current].title, current) : ""}
    chapters={bands}
    selectedChapter={sel}
    onchapterpick={(i) => (sel = i)}
    onchapteredit={editable ? (i, ms) => setStart(i, ms / 1000) : undefined}
    contextItems={timelineCtx}
    controls={chapBar}
  />

  {#snippet side()}
    <div class="ch-panel">
      <div class="ch-sum">
        <span class="ch-k">{draft.length === 0 ? "Aucun chapitre" : `${draft.length} chapitre${draft.length > 1 ? "s" : ""}`}</span>
        {#if dirty}<span class="ch-mod">Modifié</span>{/if}
      </div>
      {#if !editable}<div class="ch-note"><Note tone="warn">Fichier déjà traité ou en cours : les chapitres sont en lecture seule.</Note></div>{/if}
      {#if chaptersRemoved}<div class="ch-note"><Note tone="warn">Le préréglage de ce fichier supprime les chapitres à l'encodage : ces modifications n'auront pas d'effet.</Note></div>{/if}

      {#if draft.length === 0}
        <p class="ch-empty">Placez la tête de lecture puis « Marquer ici » (M) pour poser un chapitre, ou clic droit sur la frise.</p>
      {:else}
        <div class="ch-head" aria-hidden="true"><span></span><span>Début</span><span>Titre</span></div>
        <ol class="ch-list" aria-label="Chapitres">
          {#each draft as c, i (i)}
            <li class="ch-row" class:ch-row--on={i === current} class:ch-row--sel={i === sel} oncontextmenu={(e) => openRowCtx(e, i)}>
              <Button variant="ghost" class="ch-go" aria-current={i === sel ? "true" : undefined} title="Sélectionner et aller au chapitre (clic droit : actions)" onclick={() => go(i)}>
                <span class="ch-n">{i + 1}</span>
                <span class="ch-time-l">{tc(c.start_secs)}</span>
                <span class="ch-t">{chapterLabel(c.title, i)}</span>
                <span class="ch-len">{describeLength((c.end_secs - c.start_secs) * 1000)}</span>
              </Button>
              <Button size="sm" variant="ghost" class="ch-more" aria-label="Actions du chapitre {i + 1}" title="Actions du chapitre" onclick={(e) => openRowCtx(e, i)}><Ellipsis class="ico" aria-hidden="true" /></Button>
            </li>
          {/each}
        </ol>
      {/if}

      {#if focus !== null && draft[focus]}
        {@const c = draft[focus]}
        <section class="ch-edit" aria-label="Réglage du chapitre {focus + 1}">
          <div class="ch-line">
            <span class="ch-k ch-l">Titre</span>
            {#key `${focus}:${c.title}`}
              <Field size="sm" class="ch-title-input" value={c.title} placeholder={chapterLabel("", focus)} disabled={!editable}
                aria-label="Titre du chapitre {focus + 1}" onchange={(e: Event) => rename(focus, (e.currentTarget as HTMLInputElement).value)} />
            {/key}
          </div>
          <div class="ch-line">
            <span class="ch-k ch-l">Début</span>
            {#key c.start_secs}
              <Field size="sm" mono class="ch-time" value={tc(c.start_secs)} disabled={!editable} aria-label="Début du chapitre {focus + 1}"
                title="Saisir un timecode (1:02:03.250), Entrée pour valider" onchange={(e: Event) => typedStart(focus, (e.currentTarget as HTMLInputElement).value)} />
            {/key}
            <span class="ch-nudge" role="group" aria-label="Ajuster le début">
              <Button size="sm" variant="ghost" class="ch-ico" disabled={!editable} title="−100 ms" aria-label="Début −100 ms" onclick={() => setStart(focus, c.start_secs - 0.1)}><ChevronsLeft class="ico-sm" aria-hidden="true" /></Button>
              <Button size="sm" variant="ghost" class="ch-ico" disabled={!editable} title="−1 image" aria-label="Début −1 image" onclick={() => setStart(focus, c.start_secs - frameMs / 1000)}><ChevronLeft class="ico-sm" aria-hidden="true" /></Button>
              <Button size="sm" variant="ghost" class="ch-ico" disabled={!editable} title="+1 image" aria-label="Début +1 image" onclick={() => setStart(focus, c.start_secs + frameMs / 1000)}><ChevronRight class="ico-sm" aria-hidden="true" /></Button>
              <Button size="sm" variant="ghost" class="ch-ico" disabled={!editable} title="+100 ms" aria-label="Début +100 ms" onclick={() => setStart(focus, c.start_secs + 0.1)}><ChevronsRight class="ico-sm" aria-hidden="true" /></Button>
              <Button size="sm" variant="ghost" class="ch-ico" disabled={!editable} title="Caler sur la position" aria-label="Début sur la position" onclick={() => setStart(focus, nowSecs())}><Crosshair class="ico-sm" aria-hidden="true" /></Button>
            </span>
          </div>
          <div class="ch-acts">
            <span class="ch-k">Durée {describeLength((c.end_secs - c.start_secs) * 1000)}</span>
            <span class="ch-gap"></span>
            <Button size="sm" variant="secondary" onclick={() => playChapter(focus)}><Play class="ico-sm" aria-hidden="true" />Lire</Button>
            <Button size="sm" variant="ghost" disabled={!editable} title="Supprimer (Suppr) : le précédent absorbe sa durée" onclick={() => remove(focus)}><Trash2 class="ico-sm" aria-hidden="true" />Supprimer</Button>
          </div>
        </section>
      {/if}

      <section class="ch-forms" aria-label="Ajouter et décaler">
        <div class="ch-line">
          <Field size="sm" mono class="ch-f-start" bind:value={newStart} placeholder="Position" disabled={!editable} aria-label="Début du nouveau chapitre (vide = position)" />
          <Field size="sm" class="ch-f-title" bind:value={newTitle} placeholder="Titre (facultatif)" disabled={!editable} aria-label="Titre du nouveau chapitre"
            onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter") addManual(); }} />
          <Button size="sm" variant="secondary" disabled={!editable} title="Ajouter un chapitre au début saisi (vide = position)" onclick={addManual}><Plus class="ico-sm" aria-hidden="true" />Ajouter</Button>
        </div>
        <div class="ch-line">
          <Field size="sm" mono class="ch-f-start" bind:value={shiftText} placeholder="+2.5 / -1:30" disabled={!editable || draft.length === 0} aria-label="Décalage de tous les chapitres"
            onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter") shiftAll(); }} />
          <Button size="sm" variant="secondary" disabled={!editable || draft.length === 0 || !shiftText.trim()} title="Décaler tous les chapitres du même temps" onclick={shiftAll}>Décaler tous</Button>
        </div>
      </section>
    </div>
  {/snippet}
</SyncShell>

<!-- Actions d'un chapitre : menu de la frise (`at` = instant cliqué) et menu d'une ligne (`at` = position). -->
{#snippet chapItems(i: number, at: number, here: string, act: (fn: () => void) => void)}
  {@const c = draft[i]}
  {@const inside = !!c && at > c.start_secs + 0.001 && at < c.end_secs}
  <MenuItem onclick={() => act(() => go(i))}><ArrowLeftToLine class="ico-sm shrink-0" /> Aller au chapitre</MenuItem>
  <MenuItem onclick={() => act(() => playChapter(i))}><Play class="ico-sm shrink-0" /> Lire le chapitre</MenuItem>
  <MenuSeparator />
  <MenuItem disabled={!editable} title={tc(at)} onclick={() => act(() => setStart(i, at))}><Crosshair class="ico-sm shrink-0" /> Caler le début {here}</MenuItem>
  <MenuItem disabled={!editable || !inside} note={inside ? undefined : "Position hors du chapitre"} title={tc(at)} onclick={() => act(() => markAt(at, c?.title ?? ""))}>
    <Scissors class="ico-sm shrink-0" /> Scinder {here}
  </MenuItem>
  <MenuItem disabled={!editable} title={tc(at)} onclick={() => act(() => markAt(at))}><BookmarkPlus class="ico-sm shrink-0" /> Nouveau chapitre {here}</MenuItem>
  <MenuItem disabled={!editable} value="F2" onclick={() => act(() => { sel = i; void renameFocus(); })}><Pencil class="ico-sm shrink-0" /> Renommer…</MenuItem>
  <MenuSeparator />
  <MenuItem disabled={!editable || i === 0} note={i === 0 ? "Premier chapitre" : undefined} onclick={() => act(() => mergePrev(i))}><Merge class="ico-sm shrink-0" /> Fusionner avec le précédent</MenuItem>
  <MenuItem disabled={!editable || i + 1 >= draft.length} note={i + 1 >= draft.length ? "Dernier chapitre" : undefined} onclick={() => act(() => mergeNext(i))}><Merge class="ico-sm shrink-0" /> Fusionner avec le suivant</MenuItem>
  <MenuSeparator />
  <MenuItem danger disabled={!editable} title="Le précédent absorbe sa durée (Ctrl+Z pour annuler)" onclick={() => act(() => remove(i))}><Trash2 class="ico-sm shrink-0" /> Supprimer</MenuItem>
{/snippet}

{#snippet timelineCtx(t: TimelineTarget, act: (fn: () => void) => void)}
  {#if t.kind === "chapter"}
    {@render chapItems(t.index, Math.round(t.ms) / 1000, "ici", act)}
  {:else}
    <MenuItem disabled={!editable} onclick={() => act(() => markAt(Math.round(t.ms) / 1000))}><BookmarkPlus class="ico-sm shrink-0" /> Nouveau chapitre ici</MenuItem>
  {/if}
{/snippet}

{#snippet chapBar()}
  <div class="ch-bar" role="group" aria-label="Chapitres">
    <Button size="sm" variant="secondary" disabled={!editable} title="Nouveau chapitre à la position (M ; Maj + M pour le nommer)" onclick={() => markAt(nowSecs())}>
      <BookmarkPlus class="ico-sm" aria-hidden="true" />Marquer ici
    </Button>
    <Button size="sm" variant="secondary" disabled={!editable || current < 0} title="Couper le chapitre en cours à la position, même titre (S)" onclick={() => splitAt(nowSecs())}>
      <Scissors class="ico-sm" aria-hidden="true" />Scinder ici
    </Button>
    <Button size="sm" variant="ghost" disabled={!editable || focus === null} title="Début du chapitre sélectionné sur la position" onclick={() => { if (focus !== null) setStart(focus, nowSecs()); }}>
      <Crosshair class="ico-sm" aria-hidden="true" />Caler le début ici
    </Button>
    <span class="ch-sep" aria-hidden="true"></span>
    <Button size="sm" variant="ghost" class="ch-ico" disabled={prevIdx < 0} title="Chapitre précédent (Page préc.)" aria-label="Chapitre précédent" onclick={() => go(prevIdx)}><ChevronLeft class="ico-sm" aria-hidden="true" /></Button>
    <Button size="sm" variant="ghost" class="ch-ico" disabled={nextIdx < 0} title="Chapitre suivant (Page suiv.)" aria-label="Chapitre suivant" onclick={() => go(nextIdx)}><ChevronRight class="ico-sm" aria-hidden="true" /></Button>
    <Button size="sm" variant="ghost" class="ch-ico" disabled={past.length === 0} title="Annuler (Ctrl+Z)" aria-label="Annuler" onclick={undo}><Undo2 class="ico-sm" aria-hidden="true" /></Button>
    <Button size="sm" variant="ghost" class="ch-ico" disabled={future.length === 0} title="Rétablir (Ctrl+Y)" aria-label="Rétablir" onclick={redo}><Redo2 class="ico-sm" aria-hidden="true" /></Button>
    <span class="ch-gap"></span>
    <Button size="sm" variant="ghost" disabled={!editable || sameChapters(draft, source)} title="Revenir aux chapitres du fichier source (annulable)" onclick={revertToSource}>
      <RotateCcw class="ico-sm" aria-hidden="true" />Revenir à la source
    </Button>
  </div>
{/snippet}

{#if rowCtx && draft[rowCtx.index]}
  {@const i = rowCtx.index}
  <Menu x={rowCtx.x} y={rowCtx.y} label="Chapitre {i + 1}" class="ctx-menu" onclose={() => (rowCtx = null)}>
    <div class="ctx-filename"><span class="truncate">{chapterLabel(draft[i].title, i)}</span></div>
    <div class="ctx-detect-info">{tc(draft[i].start_secs)} · {describeLength((draft[i].end_secs - draft[i].start_secs) * 1000)}</div>
    <MenuSeparator />
    {@render chapItems(i, nowSecs(), "à la position", rowAct)}
  </Menu>
{/if}

<style>
  .ch-bar { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; padding: var(--sp-3) var(--sp-6); border-top: 1px solid var(--color-border); background: var(--color-layer-1); }
  .ch-sep { width: 1px; align-self: stretch; margin: var(--sp-1) var(--sp-2); background: var(--color-border); }
  .ch-gap { flex: 1 1 auto; }
  :global(.studio-chapters-view) :global(.ch-ico) { padding: var(--sp-2); min-width: 0; }

  .ch-panel { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; }
  .ch-sum { display: flex; align-items: baseline; justify-content: space-between; padding: var(--sp-6) var(--sp-5) var(--sp-3); }
  .ch-sum > .ch-k:first-child { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  /* Maquette L3-10 : en-tête de colonnes, lignes n° · début · titre · « … ». */
  .ch-head { display: grid; grid-template-columns: 2rem 7.5rem 1fr; gap: var(--sp-3); padding: var(--sp-2) var(--sp-5) var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }
  .ch-k { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ch-mod { font-size: var(--fs-xs); color: var(--color-warning); }
  .ch-note { padding: var(--sp-3) var(--sp-5) 0; }
  .ch-empty { margin: 0; padding: var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; }

  .ch-edit { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border); background: var(--color-layer-1); }
  .ch-line { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .ch-l { flex: none; width: 3rem; }
  .ch-line :global(.ch-title-input), .ch-line :global(.ch-time), .ch-line :global(.ch-f-title) { flex: 1 1 auto; min-width: 0; }
  .ch-line :global(.ch-f-start) { flex: 0 1 9rem; min-width: 0; }
  .ch-nudge { flex: none; display: flex; }
  .ch-acts { display: flex; align-items: center; gap: var(--sp-2); }

  .ch-list { list-style: none; margin: 0; padding: 0 var(--sp-2) var(--sp-4); border-bottom: 1px solid var(--color-border); }
  .ch-row { display: flex; align-items: center; border-radius: var(--r-ctl); }
  .ch-row--on { box-shadow: var(--sh-row-bar); }
  .ch-row--sel { background: var(--color-layer-2); }
  .ch-row :global(.ch-go) { flex: 1 1 auto; min-width: 0; height: 42px; justify-content: flex-start; gap: var(--sp-3); padding: 0 var(--sp-3); border-radius: var(--r-ctl); font-weight: 400; }
  .ch-row :global(.btn.ch-more) { flex: none; width: var(--ctl-h-sm); padding: 0; margin-right: var(--sp-2); color: var(--color-subtext); }
  .ch-n { flex: none; width: 2rem; padding-left: var(--sp-2); text-align: left; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .ch-t { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; font-size: var(--fs-body-lg); color: var(--color-text); }
  .ch-time-l { flex: none; width: 7.5rem; text-align: left; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .ch-len { flex: none; min-width: 4rem; text-align: right; font-size: var(--fs-xs); color: var(--color-subtext); }

  .ch-forms { display: flex; flex-direction: column; gap: var(--sp-2); margin-top: auto; padding: var(--sp-4) var(--sp-5); border-top: 1px solid var(--color-border); }
</style>
