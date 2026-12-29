<!--
  StudioChaptersView — chapitres du Studio : voir et éditer les chapitres EN VOYANT l'image.
    · Liste et frise : un titre par chapitre ; sur la frise, le début se tire ; clic droit = menu (aller, lire, caler le
      début, scinder, nouveau, renommer, fusionner, supprimer).
    · Zone de réglage : le chapitre choisi (début, titre, lire, scinder, fusionner, retirer de la vidéo, supprimer) ;
      « Régler » : décaler tous les chapitres, revenir à ceux du fichier, tout supprimer.
    · Touches : M (Maj + M = poser et nommer), S scinder, F2 renommer, Page préc. / suiv.
  Brouillon par fichier (repris dans l'historique commun) : « Appliquer » l'écrit (`encoder.setFileChapters`), « Annuler »
  l'abandonne ; quitter le Studio le garde. Logique pure : #lib/stores/encoding/chapterEdits.
-->
<script module lang="ts">
  import type { ChapterInfo } from "#lib/stores/types";
  import type { Draft } from "#lib/sync/studioHistory.svelte";
  const sessions = new Map<string, Draft<ChapterInfo[]>>();
</script>

<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import { ArrowLeftToLine, BookmarkPlus, Crosshair, Merge, Pencil, Play, Scissors, Trash2 } from "@lucide/svelte";
  import { Button, Field, MenuItem, MenuSeparator } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { useStage } from "#lib/sync/studioStage.svelte";
  import { trackDraft } from "#lib/sync/studioHistory.svelte";
  import type { TimelineTarget } from "#lib/sync/timelineModel";
  import {
    addChapter, chapterLabel, cloneChapters, effectiveChapters, formatTimecodeMs, mergeWithNext, parseSignedTimecode,
    relinkChapters, removeChapter, renameChapter, sameChapters, shiftAllChapters, shiftChapterStart,
  } from "#lib/stores/encoding/chapterEdits";
  import { chapterIndexAt, nextChapterIndex, previousChapterIndex } from "#lib/inspector/chapterEditorModel";
  import { describeLength } from "#lib/sync/cutModel";
  import { clock } from "#lib/sync/studioRows";
  import type { AppFile } from "#lib/stores/types";
  import EditPanel from "./EditPanel.svelte";
  import TimeEdit from "./TimeEdit.svelte";

  let { file }: { file: AppFile } = $props();

  const stage = useStage();

  const durationSecs = untrack(() => file.duration_secs);
  const durationMs = Math.round(durationSecs * 1000);
  const frameMs = untrack(() => 1000 / (file.fps && file.fps > 0 ? file.fps : 25));
  const saved = untrack(() => relinkChapters(effectiveChapters(file), durationSecs));
  const source = untrack(() => relinkChapters(file.chapters ?? [], durationSecs));
  const session = untrack(() => sessions.get(file.path) ?? { value: cloneChapters(saved), past: [], future: [] });
  sessions.set(untrack(() => file.path), session);

  let draft = $state.raw<ChapterInfo[]>(session.value);
  let sel = $state<number | null>(null);
  const push = trackDraft(stage.history, "chapters", session, (v) => {
    if (v.length !== draft.length) sel = null;
    draft = v;
  });
  onDestroy(() => stage.history.drop("chapters"));
  const dirty = $derived(!sameChapters(draft, saved));
  /** Même condition que le store (`setFileChapters` refuse hors « prêt »). */
  const editable = $derived(file.status === "ready");
  const chaptersRemoved = $derived(encoder.fileSettings(file).chaptersMode === "remove");

  /** Nouvelle liste (annulable) ; `focusSecs` sélectionne le chapitre qui commence là (ou qui le contient). */
  function commit(next: ChapterInfo[] | null, refusal: string, focusSecs: number | null = null): boolean {
    if (!editable) { notice.show("Fichier déjà traité ou en cours : chapitres non modifiables."); return false; }
    if (!next) {
      notice.show(refusal);
      encoder.log(refusal, "warn");
      return false;
    }
    if (sameChapters(next, draft)) return true;
    push(next);
    if (focusSecs !== null) {
      const i = chapterIndexAt(next, focusSecs);
      sel = i < 0 ? null : i;
      if (sel !== null) stage.select("chapters");
    }
    return true;
  }

  // ── Lecteur ──
  const nowMs = $derived(stage.host.currentTimeMs);
  const nowSecs = () => Math.round(stage.host.currentTimeMs) / 1000;

  /** « Lire le chapitre » : de son début à sa fin, puis pause. */
  let stopAt: number | null = null;
  $effect(() => {
    if (nowMs >= (stopAt ?? Infinity)) { stopAt = null; stage.el?.pause(); }
  });
  function playChapter(i: number) {
    const c = draft[i];
    if (!c) return;
    pick(i, true);
    stopAt = c.end_secs * 1000;
    void stage.el?.play().catch(() => {});
  }

  // ── Dérivés ──
  const current = $derived(chapterIndexAt(draft, nowMs / 1000));
  const bands = $derived(draft.map((c, i) => ({ startMs: c.start_secs * 1000, endMs: c.end_secs * 1000, title: chapterLabel(c.title, i) })));
  const prevIdx = $derived(previousChapterIndex(draft, nowMs / 1000, frameMs / 1000));
  const nextIdx = $derived(nextChapterIndex(draft, nowMs / 1000, frameMs / 1000));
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
  function rename(i: number, title: string) {
    if (draft[i] && draft[i].title !== title.trim()) commit(renameChapter(draft, i, title.trim()), "", draft[i].start_secs);
  }
  function remove(i: number) { commit(removeChapter(draft, i, durationSecs), ""); sel = null; }
  function mergeNext(i: number) { if (i + 1 < draft.length) commit(mergeWithNext(draft, i, durationSecs), "", draft[i].start_secs); }
  function mergePrev(i: number) { if (i > 0) commit(mergeWithNext(draft, i - 1, durationSecs), "", draft[i - 1].start_secs); }
  function pick(i: number, go: boolean) {
    if (!draft[i]) return;
    sel = i;
    stage.select("chapters");
    stopAt = null;
    if (go) stage.seek(draft[i].start_secs * 1000 + 1);
  }
  function revertToSource() {
    commit(cloneChapters(source), "");
    notice.show(source.length ? `Chapitres de la source rétablis (${source.length}).` : "La source n'a pas de chapitre : liste vidée.");
  }

  /** Va dans le titre du chapitre choisi (Maj + M, « Renommer »). */
  async function renameFocus() {
    await tick();
    const el = document.querySelector<HTMLInputElement>(".studio-frame .ch-title-input");
    el?.focus();
    el?.select();
  }

  // Décalage de tous les chapitres.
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
      return false;
    }
    notice.show(sameChapters(draft, source) ? "Chapitres de la source conservés." : `Chapitres enregistrés (${draft.length}).`);
    sessions.delete(file.path);
    return true;
  }

  const removeRange = $derived(stage.tool("cut")?.removeRange);

  stage.register(() => ({
    id: "chapters",
    label: "Chapitres",
    head,
    edit: sel !== null && draft[sel] ? edit : undefined,
    tune,
    selected: sel,
    pick,
    dirty: dirty && editable,
    apply,
    discard: () => sessions.delete(file.path),
    quick: [
      { label: "Chapitre", title: "Nouveau chapitre à l'image affichée (Maj : le nommer aussitôt)", key: "m", run: (shift) => markAt(nowSecs(), "", shift), disabled: !editable },
    ],
    keys: {
      pageup: () => pick(prevIdx, true),
      pagedown: () => pick(nextIdx, true),
    },
    itemKeys: {
      s: () => splitAt(nowSecs()),
      f2: () => void renameFocus(),
      delete: () => { if (sel !== null) remove(sel); },
    },
    player: {
      badge: current >= 0 ? chapterLabel(draft[current].title, current) : "",
      chapters: bands,
      onchapteredit: editable ? (i, ms) => setStart(i, ms / 1000) : undefined,
      contextItems: timelineCtx,
    },
  }));
</script>

{#snippet head()}
  {#if chaptersRemoved}
    <span class="ch-warn" title="Le préréglage de ce fichier supprime les chapitres à l'encodage : ces modifications n'auront pas d'effet.">{draft.length}, non gardés</span>
  {:else}
    <span title={editable ? undefined : "Fichier déjà traité ou en cours : chapitres en lecture seule."}>{draft.length}{editable ? "" : ", lecture seule"}</span>
  {/if}
{/snippet}

{#snippet edit()}
  {#if sel !== null && draft[sel]}
    {@const i = sel}
    {@const c = draft[i]}
    {@const inside = nowMs / 1000 > c.start_secs + 0.001 && nowMs / 1000 < c.end_secs}
    <EditPanel title="Chapitre {i + 1} sur {draft.length}" aside={describeLength((c.end_secs - c.start_secs) * 1000)} onclose={() => stage.close()}>
      <div class="ep-line">
        <TimeEdit label="Début" of="du chapitre {i + 1}" ms={Math.round(c.start_secs * 1000)} {frameMs} disabled={!editable} onset={(ms) => setStart(i, ms / 1000)} onhere={() => setStart(i, nowSecs())} />
        <span class="ep-gap"></span>
        <span class="ep-k ep-cut" title="La fin suit le début du chapitre suivant">Fin {clock(c.end_secs * 1000, 3)}</span>
      </div>
      <div class="ep-line">
        {#key `${i}:${c.title}`}
          <Field size="sm" class="ch-title-input" value={c.title} placeholder={chapterLabel("", i)} disabled={!editable} aria-label="Titre du chapitre {i + 1}"
            onchange={(e: Event) => rename(i, (e.currentTarget as HTMLInputElement).value)}
            onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.stopPropagation(); (e.currentTarget as HTMLInputElement).blur(); } }} />
        {/key}
      </div>
      {#snippet foot()}
        <Button size="sm" variant="secondary" title="Lire ce chapitre, puis s'arrêter" onclick={() => playChapter(i)}>Lire</Button>
        <Button size="sm" variant="ghost" disabled={!editable || !inside} title={inside ? "Couper le chapitre à l'image affichée (S)" : "L'image affichée est hors du chapitre"} onclick={() => splitAt(nowSecs())}>Scinder</Button>
        <Button size="sm" variant="ghost" disabled={!editable || i === 0} title="Réunir avec le chapitre précédent" onclick={() => mergePrev(i)}>Fusionner</Button>
        <Button size="sm" variant="ghost" disabled={!removeRange} title="Retirer ce chapitre de la vidéo (coupe)" onclick={() => removeRange?.(Math.round(c.start_secs * 1000), Math.round(c.end_secs * 1000))}>Retirer</Button>
        <span class="ep-gap"></span>
        <Button size="sm" variant="danger" class="btn-ghost" disabled={!editable} title="Supprimer le repère du chapitre (Suppr) : la vidéo n'est pas coupée" onclick={() => remove(i)}>Supprimer</Button>
      {/snippet}
    </EditPanel>
  {/if}
{/snippet}

{#snippet tune()}
  <EditPanel title="Tous les chapitres" aside={draft.length === 0 ? "Aucun chapitre" : `${draft.length} chapitre${draft.length > 1 ? "s" : ""}`} onclose={() => stage.close()}>
    <div class="ep-line">
      <span class="ep-k">Décaler tous de</span>
      <Field size="sm" mono class="ch-shift" bind:value={shiftText} placeholder="+2.5 ou -1:30" disabled={!editable || draft.length === 0} aria-label="Décalage de tous les chapitres"
        onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter") shiftAll(); }} />
      <Button size="sm" variant="secondary" disabled={!editable || draft.length === 0 || !shiftText.trim()} title="Décaler tous les chapitres du même temps" onclick={shiftAll}>Décaler</Button>
    </div>
    <p class="ep-text">{!editable ? "Fichier déjà traité ou en cours : les chapitres sont en lecture seule." : chaptersRemoved ? "Le préréglage de ce fichier supprime les chapitres à l'encodage : ces modifications n'auront pas d'effet." : "« Chapitre » (M) en pose un à l'image affichée."}</p>
    {#snippet foot()}
      <Button size="sm" variant="ghost" disabled={!editable || sameChapters(draft, source)} title="Revenir aux chapitres du fichier source (annulable)" onclick={revertToSource}>Chapitres du fichier</Button>
      <span class="ep-gap"></span>
      <Button size="sm" variant="danger" class="btn-ghost" disabled={!editable || draft.length === 0} title="Supprimer tous les chapitres (annulable)" onclick={() => commit([], "")}>Tout supprimer</Button>
    {/snippet}
  </EditPanel>
{/snippet}

<!-- Actions d'un chapitre : menu de la frise (`at` = instant cliqué) et menu de la liste (`at` = image affichée). -->
{#snippet chapItems(i: number, at: number, here: string, act: (fn: () => void) => void)}
  {@const c = draft[i]}
  {@const inside = !!c && at > c.start_secs + 0.001 && at < c.end_secs}
  <MenuItem onclick={() => act(() => pick(i, true))}><ArrowLeftToLine class="ico-sm shrink-0" /> Aller au chapitre</MenuItem>
  <MenuItem onclick={() => act(() => playChapter(i))}><Play class="ico-sm shrink-0" /> Lire le chapitre</MenuItem>
  <MenuSeparator />
  <MenuItem disabled={!editable} title={tc(at)} onclick={() => act(() => setStart(i, at))}><Crosshair class="ico-sm shrink-0" /> Caler le début {here}</MenuItem>
  <MenuItem disabled={!editable || !inside} note={inside ? undefined : "Position hors du chapitre"} title={tc(at)} onclick={() => act(() => markAt(at, c?.title ?? ""))}>
    <Scissors class="ico-sm shrink-0" /> Scinder {here}
  </MenuItem>
  <MenuItem disabled={!editable} title={tc(at)} onclick={() => act(() => markAt(at))}><BookmarkPlus class="ico-sm shrink-0" /> Nouveau chapitre {here}</MenuItem>
  <MenuItem disabled={!editable} value="F2" onclick={() => act(() => { pick(i, false); void renameFocus(); })}><Pencil class="ico-sm shrink-0" /> Renommer…</MenuItem>
  <MenuSeparator />
  <MenuItem disabled={!editable || i === 0} note={i === 0 ? "Premier chapitre" : undefined} onclick={() => act(() => mergePrev(i))}><Merge class="ico-sm shrink-0" /> Fusionner avec le précédent</MenuItem>
  <MenuItem disabled={!editable || i + 1 >= draft.length} note={i + 1 >= draft.length ? "Dernier chapitre" : undefined} onclick={() => act(() => mergeNext(i))}><Merge class="ico-sm shrink-0" /> Fusionner avec le suivant</MenuItem>
  <MenuSeparator />
  <MenuItem danger disabled={!editable} title="Le précédent absorbe sa durée (Ctrl+Z pour annuler)" onclick={() => act(() => remove(i))}><Trash2 class="ico-sm shrink-0" /> Supprimer</MenuItem>
{/snippet}

{#snippet timelineCtx(t: TimelineTarget, act: (fn: () => void) => void)}
  {#if t.kind === "chapter"}
    {@render chapItems(t.index, Math.round(t.ms) / 1000, t.atHead ? "à l'image affichée" : "ici", act)}
  {:else}
    <MenuItem disabled={!editable} onclick={() => act(() => markAt(Math.round(t.ms) / 1000))}><BookmarkPlus class="ico-sm shrink-0" /> Nouveau chapitre ici</MenuItem>
  {/if}
{/snippet}

<style>
  .ch-warn { color: var(--color-warning); }
  :global(input.ch-title-input) { flex: 1 1 0; }
  :global(input.ch-shift) { width: 8rem; }
</style>
