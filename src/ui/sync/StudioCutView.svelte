<!--
  StudioCutView — Studio, onglet Couper : retirer des passages de la vidéo (générique, récapitulatif, publicité…).
    · Scène : la vidéo, la barre de coupe et la frise.
        Barre : « Début ici » / « Fin ici » (I / O), « Depuis le début » / « Jusqu'à la fin », passage précédent /
        suivant ([ / ]), annuler / rétablir (Ctrl+Z / Ctrl+Y), « Sauter les passages retirés ».
        Frise : passages hachurés ; bords à tirer ; Maj + glisser crée un passage ; clic droit = menu (passage :
        aller, lire le raccord, bords ici, garder ; frise vide : bords de coupe, depuis le début, jusqu'à la fin,
        retirer le chapitre).
    · Colonne : durée finale ; réglage fin du passage sélectionné (temps saisis, ±1 image, ±100 ms) ; liste des
      passages (clic = sélectionner et y aller ; clic droit = menu) ; chapitres du fichier (« Retirer ») ; notes.
  Brouillon : « Appliquer » écrit les passages sur le fichier (`AppFile.cuts`) ; « Annuler » l'abandonne. Changer
  d'onglet ou revenir à la file garde le brouillon (session par fichier). Le Rust applique les coupes à l'encodage
  (services::media::cuts) ; la logique pure est dans #lib/sync/cutModel.
-->
<script module lang="ts">
  import type { CutRange } from "#lib/stores/types";
  /** Brouillon, historique et position par fichier : conservés en changeant d'onglet ou en revenant à la file. */
  const sessions = new Map<string, { draft: CutRange[]; past: CutRange[][]; future: CutRange[][]; resumeMs: number | null }>();
</script>

<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import {
    ArrowLeftToLine, ArrowRightToLine, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Crosshair, ListVideo,
    Play, Redo2, Scissors, Trash2, Undo2,
  } from "@lucide/svelte";
  import { Button, Field, Menu, MenuItem, MenuSeparator, Note, Switch } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { playerVolume, VOLUME_STEP } from "#lib/stores/app/playerVolume.svelte";
  import { createVideoStore, webViewCanPlay } from "#lib/subtitles/videoStore.svelte";
  import { formatTimestamp, parseTimeInput } from "#lib/subtitles/syncModel";
  import { startSecond } from "#lib/inspector/previewModel";
  import { isEditableTarget, viewKeyTarget } from "#lib/ui/focusZones";
  import type { TimelineTarget } from "#lib/sync/timelineModel";
  import {
    addCut, chapterAt, cutAt, cutIndexNear, describeLength, isRemoved, neighborCut, normalizeCuts, removeCutAt,
    removedMs, sameCuts, setCutAt, MIN_CUT_MS,
  } from "#lib/sync/cutModel";
  import type { AppFile, ChapterInfo } from "#lib/stores/types";
  import SyncShell from "./SyncShell.svelte";
  import StudioPlayer from "./StudioPlayer.svelte";

  let { file, onclose }: { file: AppFile; onclose: () => void } = $props();

  const durationMs = untrack(() => Math.round(file.duration_secs * 1000));
  const frameMs = untrack(() => 1000 / (file.fps && file.fps > 0 ? file.fps : 25));
  /** Passages écrits sur le fichier (point de retour d'« Annuler »). */
  const saved = untrack(() => normalizeCuts(file.cuts, durationMs));
  const session = untrack(() => sessions.get(file.path) ?? { draft: saved.map((c) => ({ ...c })), past: [], future: [], resumeMs: null });
  sessions.set(untrack(() => file.path), session);

  let draft = $state<CutRange[]>(session.draft);
  let past = $state<CutRange[][]>(session.past);
  let future = $state<CutRange[][]>(session.future);
  $effect(() => {
    session.draft = $state.snapshot(draft) as CutRange[];
    session.past = $state.snapshot(past) as CutRange[][];
    session.future = $state.snapshot(future) as CutRange[][];
  });
  const dirty = $derived(!sameCuts(draft, saved));

  /** Passage sélectionné (réglage fin, Suppr, surlignage sur la frise). */
  let sel = $state<number | null>(null);
  let markIn = $state<number | null>(null);
  let markOut = $state<number | null>(null);
  let skip = $state(true);

  /** Nouvelle liste de passages (annulable) ; `focusMs` sélectionne le passage qui contient cet instant. */
  function commit(next: CutRange[], focusMs: number | null = null) {
    if (sameCuts(next, draft)) return;
    past = [...past.slice(-99), draft];
    future = [];
    draft = next;
    sel = focusMs === null ? null : cutIndexNear(next, focusMs);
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
  const videoEl = () => document.querySelector<HTMLVideoElement>(".studio-cut-view video");
  const now = () => Math.round(currentTimeMs);

  onMount(() => { void video.open(file.path, webViewCanPlay, { audioIndex: 0 }); });
  onDestroy(() => {
    session.resumeMs = currentTimeMs > 0 ? currentTimeMs : null;
    void video.close();
  });

  // « Sauter les passages retirés » (et « Lire le raccord ») : seulement en lecture, et seulement en ENTRANT dans un
  // passage — on peut toujours s'y placer à la main pour régler ses bords.
  let joinStopAt: number | null = null;
  let lastMs = 0;
  $effect(() => {
    const t = currentTimeMs;
    const prev = lastMs;
    lastMs = t;
    const v = videoEl();
    if (joinStopAt !== null && t >= joinStopAt) { joinStopAt = null; v?.pause(); return; }
    if (!skip && joinStopAt === null) return;
    const c = cutAt(draft, t);
    if (c && prev < c.start_ms && t - prev < 2000 && v?.paused === false) untrack(() => seek(c.end_ms));
  });
  /** Lit 3 s avant le passage puis saute au raccord et s'arrête 3 s après : on entend la coupe telle qu'elle sera. */
  function playJoin(i: number) {
    const c = draft[i];
    if (!c) return;
    sel = i;
    joinStopAt = Math.min(durationMs, c.end_ms + 3000);
    seek(Math.max(0, c.start_ms - 3000));
    void videoEl()?.play().catch(() => {});
  }

  // ── Dérivés d'affichage ──
  const finalMs = $derived(Math.max(0, durationMs - removedMs(draft)));
  const ts = (ms: number) => formatTimestamp(ms).replace(",", ".");
  const bands = $derived(draft.map((c) => ({ startMs: c.start_ms, endMs: c.end_ms })));
  const markers = $derived([
    ...(markIn !== null ? [{ ms: markIn, label: "Début" }] : []),
    ...(markOut !== null ? [{ ms: markOut, label: "Fin" }] : []),
  ]);
  const current = $derived(draft.findIndex((c) => currentTimeMs >= c.start_ms && currentTimeMs < c.end_ms));
  const focus = $derived(sel !== null && draft[sel] ? sel : current >= 0 ? current : null);
  const chapters = $derived<ChapterInfo[]>(file.custom_chapters ?? file.chapters ?? []);
  const prevCut = $derived(neighborCut(draft, currentTimeMs, -1));
  const nextCut = $derived(neighborCut(draft, currentTimeMs, 1));

  // ── Actions ──
  function commitMarks() {
    if (markIn === null || markOut === null) return;
    const [a, b] = [Math.min(markIn, markOut), Math.max(markIn, markOut)];
    if (b - a >= MIN_CUT_MS) commit(addCut(draft, a, b, durationMs), a);
    markIn = null;
    markOut = null;
  }
  function setIn(ms = now()) { markIn = ms; commitMarks(); }
  function setOut(ms = now()) { markOut = ms; commitMarks(); }
  function clearMarks() { markIn = null; markOut = null; }
  function fromStart(ms = now()) { if (ms >= MIN_CUT_MS) commit(addCut(draft, 0, ms, durationMs), 0); }
  function toEnd(ms = now()) { if (durationMs - ms >= MIN_CUT_MS) commit(addCut(draft, ms, durationMs, durationMs), ms); }

  /** Règle un bord du passage `i` ; refuse un passage inversé ou trop court. */
  function setEdge(i: number, edge: "start" | "end", ms: number) {
    const c = draft[i];
    if (!c) return;
    const t = Math.round(Math.min(durationMs, Math.max(0, ms)));
    const next = edge === "start" ? { ...c, start_ms: t } : { ...c, end_ms: t };
    if (next.end_ms - next.start_ms < MIN_CUT_MS) {
      notice.show(edge === "start" ? "Le début doit précéder la fin du passage." : "La fin doit suivre le début du passage.");
      return;
    }
    commit(setCutAt(draft, i, next, durationMs), next.start_ms);
  }
  function typedEdge(i: number, edge: "start" | "end", raw: string) {
    const ms = parseTimeInput(raw);
    if (ms === null) { notice.show("Temps illisible : HH:MM:SS.mmm, MM:SS ou secondes."); return; }
    setEdge(i, edge, ms);
  }
  function remove(i: number) { commit(removeCutAt(draft, i)); }
  function removeChapter(ch: ChapterInfo) {
    const s = Math.round(ch.start_secs * 1000);
    const e = Math.round(ch.end_secs * 1000);
    commit(addCut(draft, s, e, durationMs), s);
    notice.show(`Chapitre retiré : ${ch.title || "sans titre"} (${describeLength(e - s)}).`);
  }
  function goCut(i: number | null) {
    if (i === null || !draft[i]) return;
    sel = i;
    seek(draft[i].start_ms);
  }

  function apply() {
    filesStore.setCuts(file.path, draft);
    notice.show(draft.length === 0 ? "Coupes retirées." : `${draft.length} passage${draft.length > 1 ? "s" : ""} retiré${draft.length > 1 ? "s" : ""} à l'encodage (${describeLength(removedMs(draft))}).`);
    sessions.delete(file.path);
    onclose();
  }
  async function confirmDiscard(): Promise<boolean> {
    const text = "Abandonner les modifications ? Les passages en cours seront perdus.";
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Couper", kind: "warning" });
    } catch {
      return window.confirm(text);
    }
  }
  async function cancel() {
    if (dirty && !(await confirmDiscard())) return;
    sessions.delete(file.path);
    onclose();
  }

  // ── Menu d'une ligne de la liste (clic droit, Maj+F10 / touche Menu) ──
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
    const zone = viewKeyTarget(e.target, document.querySelector(".studio-cut-view"));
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
          i: () => setIn(),
          o: () => setOut(),
          "[": () => goCut(prevCut),
          "]": () => goCut(nextCut),
          " ": togglePlay,
          arrowleft: () => seek(currentTimeMs - (e.shiftKey ? frameMs : 5000)),
          arrowright: () => seek(currentTimeMs + (e.shiftKey ? frameMs : 5000)),
          m: () => playerVolume.toggleMute(),
          arrowup: () => playerVolume.step(VOLUME_STEP),
          arrowdown: () => playerVolume.step(-VOLUME_STEP),
          delete: () => { if (focus !== null) remove(focus); },
          escape: () => { if (markIn !== null || markOut !== null) clearMarks(); else if (sel !== null) sel = null; else return void onclose(); },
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

<SyncShell title="Couper" {file} icon={Scissors} class="studio-cut-view" {onclose}>
  {#snippet actions()}
    <Button size="sm" variant="ghost" onclick={() => void cancel()}>Annuler</Button>
    <Button size="sm" variant="primary" disabled={!dirty} onclick={apply} title="Écrire les passages sur le fichier ; ils sont retirés à l'encodage">Appliquer</Button>
  {/snippet}

  <StudioPlayer
    {host}
    {video}
    path={file.path}
    resumeMs={session.resumeMs}
    startAtMs={startSecond(file.duration_secs) * 1000}
    {durationMs}
    fps={file.fps}
    badge={current >= 0 ? "Passage retiré" : ""}
    {markers}
    cuts={bands}
    selectedCut={sel}
    oncutpick={(i) => (sel = i)}
    oncutedit={(i, s, e) => commit(setCutAt(draft, i, { start_ms: s, end_ms: e }, durationMs), s)}
    oncutcreate={(s, e) => commit(addCut(draft, s, e, durationMs), s)}
    contextItems={timelineCtx}
    controls={cutBar}
  />

  {#snippet side()}
    <div class="cut-panel">
      <div class="cut-sum">
        <div class="cut-sum-row"><span class="cut-k">Durée finale</span><span class="cut-v">{ts(finalMs).slice(0, 8)}</span></div>
        <div class="cut-sum-row">
          <span class="cut-k">Retiré</span>
          <span class="cut-v">{draft.length === 0 ? "rien" : `${describeLength(removedMs(draft))} · ${draft.length} passage${draft.length > 1 ? "s" : ""}`}</span>
        </div>
      </div>

      {#if focus !== null}
        {@const c = draft[focus]}
        <section class="cut-edit" aria-label="Réglage du passage {focus + 1}">
          <h3 class="cut-h">Passage {focus + 1} <span class="cut-h-len">{describeLength(c.end_ms - c.start_ms)}</span></h3>
          {#each [["start", "Début", c.start_ms], ["end", "Fin", c.end_ms]] as const as [edge, label, ms] (edge)}
            <div class="cut-edge">
              <span class="cut-k cut-edge-l">{label}</span>
              {#key ms}
                <Field size="sm" mono class="cut-time" value={ts(ms)} aria-label="{label} du passage {focus + 1}" title="Saisir un temps (HH:MM:SS.mmm), Entrée pour valider"
                  onchange={(e: Event) => typedEdge(focus, edge, (e.currentTarget as HTMLInputElement).value)} />
              {/key}
              <span class="cut-nudge" role="group" aria-label="Ajuster le {label.toLowerCase()}">
                <Button size="sm" variant="ghost" class="cut-ico" title="−100 ms" aria-label="{label} −100 ms" onclick={() => setEdge(focus, edge, ms - 100)}><ChevronsLeft class="ico-sm" aria-hidden="true" /></Button>
                <Button size="sm" variant="ghost" class="cut-ico" title="−1 image" aria-label="{label} −1 image" onclick={() => setEdge(focus, edge, ms - frameMs)}><ChevronLeft class="ico-sm" aria-hidden="true" /></Button>
                <Button size="sm" variant="ghost" class="cut-ico" title="+1 image" aria-label="{label} +1 image" onclick={() => setEdge(focus, edge, ms + frameMs)}><ChevronRight class="ico-sm" aria-hidden="true" /></Button>
                <Button size="sm" variant="ghost" class="cut-ico" title="+100 ms" aria-label="{label} +100 ms" onclick={() => setEdge(focus, edge, ms + 100)}><ChevronsRight class="ico-sm" aria-hidden="true" /></Button>
                <Button size="sm" variant="ghost" class="cut-ico" title="Mettre sur la position ({ts(currentTimeMs)})" aria-label="{label} sur la position" onclick={() => setEdge(focus, edge, now())}><Crosshair class="ico-sm" aria-hidden="true" /></Button>
              </span>
            </div>
          {/each}
          <div class="cut-edit-acts">
            <Button size="sm" variant="secondary" title="3 s avant, le raccord, 3 s après" onclick={() => playJoin(focus)}><Play class="ico-sm" aria-hidden="true" />Lire le raccord</Button>
            <Button size="sm" variant="ghost" title="Garder ce passage (Suppr)" onclick={() => remove(focus)}><Trash2 class="ico-sm" aria-hidden="true" />Garder</Button>
          </div>
        </section>
      {/if}

      {#if draft.length === 0}
        <p class="cut-empty">Placez la tête de lecture au début du passage à retirer, appuyez sur « Début ici » (I), puis à sa fin sur « Fin ici » (O). Sur la frise : Maj + glisser, ou clic droit.</p>
      {:else}
        <ol class="cut-list" aria-label="Passages retirés">
          {#each draft as c, i (c.start_ms)}
            <li class="cut-row" class:cut-row--on={i === current} class:cut-row--sel={i === sel} oncontextmenu={(e) => openRowCtx(e, i)}>
              <Button variant="ghost" class="cut-go" title="Sélectionner et aller au début du passage (clic droit : actions)" aria-current={i === sel ? "true" : undefined} onclick={() => goCut(i)}>
                <span class="cut-n">{i + 1}</span>
                <span class="cut-times">{ts(c.start_ms)} → {ts(c.end_ms)}</span>
                <span class="cut-len">{describeLength(c.end_ms - c.start_ms)}</span>
              </Button>
              <Button variant="ghost" size="sm" class="cut-ico" title="Garder ce passage (Suppr)" aria-label="Supprimer le passage {i + 1}" onclick={() => remove(i)}>
                <Trash2 class="ico-sm" aria-hidden="true" />
              </Button>
            </li>
          {/each}
        </ol>
      {/if}

      {#if chapters.length > 0}
        <section class="cut-chapters" aria-label="Chapitres du fichier">
          <h3 class="cut-h"><ListVideo class="ico-sm" aria-hidden="true" /> Chapitres</h3>
          <ul class="cut-ch-list">
            {#each chapters as ch, k (k)}
              {@const s = Math.round(ch.start_secs * 1000)}
              {@const e = Math.round(ch.end_secs * 1000)}
              {@const gone = isRemoved(draft, s, e)}
              <li class="cut-ch" class:cut-ch--gone={gone}>
                <Button variant="ghost" class="cut-ch-go" title="Aller au chapitre" onclick={() => seek(s)}>
                  <span class="cut-ch-t">{ch.title || `Chapitre ${k + 1}`}</span>
                  <span class="cut-len">{ts(s).slice(0, 8)} · {describeLength(e - s)}</span>
                </Button>
                <Button size="sm" variant="ghost" disabled={gone} title={gone ? "Déjà retiré" : "Retirer tout le chapitre"} onclick={() => removeChapter(ch)}>
                  {gone ? "Retiré" : "Retirer"}
                </Button>
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      <div class="cut-note">
        <Note>Couper ré-encode la vidéo et l'audio, même avec le préréglage « Copie ». Les sous-titres texte et les chapitres sont recalés ; un sous-titre image (PGS, VobSub) est retiré.</Note>
      </div>
    </div>
  {/snippet}
</SyncShell>

<!-- Actions d'un passage : menu de la frise (`at` = instant cliqué) et menu d'une ligne (`at` = position). -->
{#snippet cutItems(i: number, at: number, here: string, act: (fn: () => void) => void)}
  <MenuItem onclick={() => act(() => goCut(i))}><ArrowLeftToLine class="ico-sm shrink-0" /> Aller au début</MenuItem>
  <MenuItem onclick={() => act(() => { sel = i; seek(draft[i].end_ms); })}><ArrowRightToLine class="ico-sm shrink-0" /> Aller à la fin</MenuItem>
  <MenuItem title="3 s avant, le raccord, 3 s après" onclick={() => act(() => playJoin(i))}><Play class="ico-sm shrink-0" /> Lire le raccord</MenuItem>
  <MenuSeparator />
  <MenuItem title={ts(at)} onclick={() => act(() => setEdge(i, "start", at))}><ArrowLeftToLine class="ico-sm shrink-0" /> Mettre le début {here}</MenuItem>
  <MenuItem title={ts(at)} onclick={() => act(() => setEdge(i, "end", at))}><ArrowRightToLine class="ico-sm shrink-0" /> Mettre la fin {here}</MenuItem>
  <MenuSeparator />
  <MenuItem danger title="Annulable (Ctrl+Z)" onclick={() => act(() => remove(i))}><Trash2 class="ico-sm shrink-0" /> Garder ce passage</MenuItem>
{/snippet}

{#snippet timelineCtx(t: TimelineTarget, act: (fn: () => void) => void)}
  {#if t.kind === "cut"}
    {@render cutItems(t.index, Math.round(t.ms), "ici", act)}
  {:else}
    {@const ms = Math.round(t.ms)}
    {@const ch = chapterAt(chapters, ms)}
    <MenuItem onclick={() => act(() => setIn(ms))}><ArrowLeftToLine class="ico-sm shrink-0" /> Début de coupe ici</MenuItem>
    <MenuItem onclick={() => act(() => setOut(ms))}><ArrowRightToLine class="ico-sm shrink-0" /> Fin de coupe ici</MenuItem>
    <MenuSeparator />
    <MenuItem onclick={() => act(() => fromStart(ms))}><ChevronsLeft class="ico-sm shrink-0" /> Retirer du début jusqu'ici</MenuItem>
    <MenuItem onclick={() => act(() => toEnd(ms))}><ChevronsRight class="ico-sm shrink-0" /> Retirer d'ici jusqu'à la fin</MenuItem>
    {#if ch}
      <MenuItem value={describeLength((ch.end_secs - ch.start_secs) * 1000)} onclick={() => act(() => removeChapter(ch))}>
        <ListVideo class="ico-sm shrink-0" /> Retirer le chapitre « {ch.title || "sans titre"} »
      </MenuItem>
    {/if}
  {/if}
{/snippet}

{#snippet cutBar()}
  <div class="cut-bar" role="group" aria-label="Coupe">
    <Button size="sm" variant={markIn !== null ? "primary" : "secondary"} title="Début du passage à retirer sur la position (I)" onclick={() => setIn()}>
      <ArrowLeftToLine class="ico-sm" aria-hidden="true" />Début ici
    </Button>
    <Button size="sm" variant={markOut !== null ? "primary" : "secondary"} title="Fin du passage à retirer sur la position (O)" onclick={() => setOut()}>
      <ArrowRightToLine class="ico-sm" aria-hidden="true" />Fin ici
    </Button>
    <span class="cut-sep" aria-hidden="true"></span>
    <Button size="sm" variant="ghost" title="Retirer tout ce qui précède la position" onclick={() => fromStart()}><ChevronsLeft class="ico-sm" aria-hidden="true" />Depuis le début</Button>
    <Button size="sm" variant="ghost" title="Retirer tout ce qui suit la position" onclick={() => toEnd()}>Jusqu'à la fin<ChevronsRight class="ico-sm" aria-hidden="true" /></Button>
    <span class="cut-sep" aria-hidden="true"></span>
    <Button size="sm" variant="ghost" class="cut-ico" disabled={prevCut === null} title="Passage précédent ([)" aria-label="Passage précédent" onclick={() => goCut(prevCut)}><ChevronLeft class="ico-sm" aria-hidden="true" /></Button>
    <Button size="sm" variant="ghost" class="cut-ico" disabled={nextCut === null} title="Passage suivant (])" aria-label="Passage suivant" onclick={() => goCut(nextCut)}><ChevronRight class="ico-sm" aria-hidden="true" /></Button>
    <Button size="sm" variant="ghost" class="cut-ico" disabled={past.length === 0} title="Annuler (Ctrl+Z)" aria-label="Annuler" onclick={undo}><Undo2 class="ico-sm" aria-hidden="true" /></Button>
    <Button size="sm" variant="ghost" class="cut-ico" disabled={future.length === 0} title="Rétablir (Ctrl+Y)" aria-label="Rétablir" onclick={redo}><Redo2 class="ico-sm" aria-hidden="true" /></Button>
    {#if markIn !== null || markOut !== null}
      <span class="cut-pending">{markIn !== null ? `Début ${ts(markIn)}` : `Fin ${ts(markOut ?? 0)}`} : placez l'autre bord</span>
      <Button size="sm" variant="ghost" onclick={clearMarks}>Effacer</Button>
    {/if}
    <span class="cut-gap"></span>
    <label class="cut-skip">
      <Switch checked={skip} onchange={(v) => (skip = v)} label="Sauter les passages retirés pendant la lecture" />
      <span>Sauter les passages retirés</span>
    </label>
  </div>
{/snippet}

{#if rowCtx && draft[rowCtx.index]}
  {@const i = rowCtx.index}
  <Menu x={rowCtx.x} y={rowCtx.y} label="Passage retiré {i + 1}" class="ctx-menu" onclose={() => (rowCtx = null)}>
    <div class="ctx-filename"><span class="truncate">Passage retiré {i + 1}</span></div>
    <div class="ctx-detect-info">{ts(draft[i].start_ms)} → {ts(draft[i].end_ms)} · {describeLength(draft[i].end_ms - draft[i].start_ms)}</div>
    <MenuSeparator />
    {@render cutItems(i, now(), "à la position", rowAct)}
  </Menu>
{/if}

<style>
  .cut-bar { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; padding: var(--sp-3) var(--sp-6); border-top: 1px solid var(--color-border); background: var(--color-layer-1); }
  .cut-sep { width: 1px; align-self: stretch; margin: var(--sp-1) var(--sp-2); background: var(--color-border); }
  .cut-pending { font-size: var(--fs-xs); color: var(--color-warning); font-variant-numeric: tabular-nums; }
  .cut-gap { flex: 1 1 auto; }
  .cut-skip { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }
  :global(.studio-cut-view) :global(.cut-ico) { padding: var(--sp-2); min-width: 0; }

  .cut-panel { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; }
  .cut-sum { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .cut-sum-row { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-4); }
  .cut-k { font-size: var(--fs-xs); color: var(--color-subtext); }
  .cut-v { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .cut-h { display: flex; align-items: center; gap: var(--sp-2); margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .cut-h-len { font-weight: 400; color: var(--color-subtext); }
  .cut-empty { margin: 0; padding: var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; }

  .cut-edit { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border); background: var(--color-layer-1); }
  .cut-edge { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .cut-edge-l { flex: none; width: 3rem; }
  .cut-edge :global(.cut-time) { flex: 1 1 auto; min-width: 0; }
  .cut-nudge { flex: none; display: flex; }
  .cut-edit-acts { display: flex; gap: var(--sp-2); }

  .cut-list { list-style: none; margin: 0; padding: 0; }
  .cut-row { display: flex; align-items: center; gap: var(--sp-2); padding: 0 var(--sp-3) 0 0; border-bottom: 1px solid var(--color-border); border-left: 2px solid transparent; }
  .cut-row--on { border-left-color: var(--color-danger); }
  .cut-row--sel { background: var(--pressed-veil); }
  .cut-row :global(.cut-go) { flex: 1 1 auto; min-width: 0; justify-content: flex-start; gap: var(--sp-3); padding: var(--sp-3) var(--sp-4); border-radius: 0; }
  .cut-n { flex: none; min-width: var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext2); font-variant-numeric: tabular-nums; }
  .cut-times { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-text); font-variant-numeric: tabular-nums; }
  .cut-len { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }

  .cut-chapters { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-4) var(--sp-5) var(--sp-3); }
  .cut-ch-list { list-style: none; margin: 0; padding: 0; }
  .cut-ch { display: flex; align-items: center; gap: var(--sp-2); }
  .cut-ch :global(.cut-ch-go) { flex: 1 1 auto; min-width: 0; justify-content: flex-start; gap: var(--sp-3); padding: var(--sp-2) var(--sp-3); }
  .cut-ch-t { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; font-size: var(--fs-xs); color: var(--color-text); }
  .cut-ch--gone .cut-ch-t { color: var(--color-subtext2); text-decoration: line-through; }
  .cut-note { margin-top: auto; padding: var(--sp-4) var(--sp-5); border-top: 1px solid var(--color-border); }
</style>
