<!--
  StudioCutView — coupes du Studio : retirer des passages de la vidéo (générique, récapitulatif, publicité…).
    · Commandes sous la vidéo : « Début coupe » (I) puis « Fin coupe » (O).
    · Frise : passages hachurés, bords à tirer ; Maj + glisser crée un passage ; clic droit = menu.
    · Zone de réglage : le passage choisi (bords, lire le raccord, étendre au début ou à la fin, garder) ; « Régler » :
      durée finale, retirer tout avant ou après l'image, tout garder.
    · Lecture : les passages retirés sont sautés (« Sauter », à gauche de la frise). Touches [ et ] : passage voisin.
  Brouillon par fichier (repris dans l'historique commun) : « Appliquer » écrit les passages (`AppFile.cuts`), « Annuler »
  l'abandonne ; quitter le Studio le garde. Le Rust applique les coupes à l'encodage (services::media::cuts) ; la logique
  pure est dans #lib/sync/cutModel.
-->
<script module lang="ts">
  import type { CutRange } from "#lib/stores/types";
  import type { Draft } from "#lib/sync/studioHistory.svelte";
  const sessions = new Map<string, Draft<CutRange[]>>();
</script>

<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { ArrowLeftToLine, ArrowRightToLine, ChevronsLeft, ChevronsRight, ListVideo, Play, Trash2 } from "@lucide/svelte";
  import { Button, MenuItem, MenuSeparator, Switch } from "#components/base";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { useStage } from "#lib/sync/studioStage.svelte";
  import { trackDraft } from "#lib/sync/studioHistory.svelte";
  import { formatTimestamp } from "#lib/subtitles/syncModel";
  import type { TimelineTarget } from "#lib/sync/timelineModel";
  import {
    addCut, chapterAt, cutAt, cutIndexNear, describeLength, neighborCut, normalizeCuts, removeCutAt,
    removedMs, sameCuts, setCutAt, MIN_CUT_MS,
  } from "#lib/sync/cutModel";
  import type { AppFile, ChapterInfo } from "#lib/stores/types";
  import EditPanel from "./EditPanel.svelte";
  import TimeEdit from "./TimeEdit.svelte";

  let { file }: { file: AppFile } = $props();

  const stage = useStage();

  const durationMs = untrack(() => Math.round(file.duration_secs * 1000));
  const frameMs = untrack(() => 1000 / (file.fps && file.fps > 0 ? file.fps : 25));
  /** Passages écrits sur le fichier (point de retour d'« Annuler »). */
  const saved = untrack(() => normalizeCuts(file.cuts, durationMs));
  const session = untrack(() => sessions.get(file.path) ?? { value: saved.map((c) => ({ ...c })), past: [], future: [] });
  sessions.set(untrack(() => file.path), session);

  let draft = $state.raw<CutRange[]>(session.value);
  /** Passage choisi (zone de réglage, Suppr, surlignage). */
  let sel = $state<number | null>(null);
  const push = trackDraft(stage.history, "cut", session, (v) => {
    if (v.length !== draft.length) sel = null;
    draft = v;
  });
  onDestroy(() => stage.history.drop("cut"));
  const dirty = $derived(!sameCuts(draft, saved));

  let markIn = $state<number | null>(null);
  let markOut = $state<number | null>(null);
  let skip = $state(true);
  const NOTE = "Couper réencode la vidéo et l'audio, même en « Copie ». Sous-titres texte et chapitres sont recalés ; un sous-titre image est retiré.";

  /** Nouvelle liste de passages (annulable) ; `focusMs` sélectionne le passage qui contient cet instant. */
  function commit(next: CutRange[], focusMs: number | null = null) {
    if (sameCuts(next, draft)) return;
    push(next);
    const i = focusMs === null ? null : cutIndexNear(next, focusMs);
    sel = i !== null && i >= 0 ? i : null;
    if (sel !== null) stage.select("cut");
  }

  // ── Lecteur ──
  const nowMs = $derived(stage.host.currentTimeMs);
  const now = () => Math.round(stage.host.currentTimeMs);

  // « Sauter les passages retirés » (et « Lire le raccord ») : seulement en lecture, et seulement en ENTRANT dans un
  // passage — on peut toujours s'y placer à la main pour régler ses bords.
  let joinStopAt: number | null = null;
  let lastMs = 0;
  $effect(() => {
    const t = nowMs;
    const prev = lastMs;
    lastMs = t;
    const v = stage.el;
    if (joinStopAt !== null && t >= joinStopAt) { joinStopAt = null; v?.pause(); return; }
    if (!skip && joinStopAt === null) return;
    const c = cutAt(draft, t);
    if (c && prev < c.start_ms && t - prev < 2000 && v?.paused === false) untrack(() => stage.seek(c.end_ms));
  });
  /** Lit 3 s avant le passage puis saute au raccord et s'arrête 3 s après : on entend la coupe telle qu'elle sera. */
  function playJoin(i: number) {
    const c = draft[i];
    if (!c) return;
    pick(i, false);
    joinStopAt = Math.min(durationMs, c.end_ms + 3000);
    stage.seek(Math.max(0, c.start_ms - 3000));
    void stage.el?.play().catch(() => {});
  }

  // ── Dérivés d'affichage ──
  const finalMs = $derived(Math.max(0, durationMs - removedMs(draft)));
  const ts = (ms: number) => formatTimestamp(ms).replace(",", ".");
  const bands = $derived(draft.map((c) => ({ startMs: c.start_ms, endMs: c.end_ms })));
  const markers = $derived([
    ...(markIn !== null ? [{ ms: markIn, label: "Début" }] : []),
    ...(markOut !== null ? [{ ms: markOut, label: "Fin" }] : []),
  ]);
  const current = $derived(draft.findIndex((c) => nowMs >= c.start_ms && nowMs < c.end_ms));
  const chapters = $derived<ChapterInfo[]>(file.custom_chapters ?? file.chapters ?? []);
  const prevCut = $derived(neighborCut(draft, nowMs, -1));
  const nextCut = $derived(neighborCut(draft, nowMs, 1));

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
  function remove(i: number) { commit(removeCutAt(draft, i)); }
  function removeRange(s: number, e: number) { commit(addCut(draft, s, e, durationMs), s); }
  function removeChapter(ch: ChapterInfo) {
    const s = Math.round(ch.start_secs * 1000);
    const e = Math.round(ch.end_secs * 1000);
    removeRange(s, e);
    notice.show(`Chapitre retiré : ${ch.title || "sans titre"} (${describeLength(e - s)}).`);
  }
  function pick(i: number | null, go: boolean) {
    if (i === null || !draft[i]) return;
    sel = i;
    stage.select("cut");
    if (go) stage.seek(draft[i].start_ms);
  }

  function apply() {
    filesStore.setCuts(file.path, draft);
    notice.show(draft.length === 0 ? "Coupes retirées." : `${draft.length} passage${draft.length > 1 ? "s" : ""} retiré${draft.length > 1 ? "s" : ""} à l'encodage (${describeLength(removedMs(draft))}).`);
    sessions.delete(file.path);
    return true;
  }

  stage.register(() => ({
    id: "cut",
    label: "Coupes",
    head,
    edit: sel !== null && draft[sel] ? edit : undefined,
    tune,
    selected: sel,
    pick,
    escape: () => { const had = markIn !== null || markOut !== null; clearMarks(); return had; },
    removeRange,
    dirty,
    apply,
    discard: () => sessions.delete(file.path),
    quick: [
      { label: "Début coupe", title: markIn !== null ? `Début posé à ${ts(markIn)} : placez la fin (Échap : abandonner)` : "Début du passage à retirer, à l'image affichée", key: "i", run: () => setIn(), active: markIn !== null },
      { label: "Fin coupe", title: markOut !== null ? `Fin posée à ${ts(markOut)} : placez le début (Échap : abandonner)` : "Fin du passage à retirer, à l'image affichée", key: "o", run: () => setOut(), active: markOut !== null },
    ],
    keys: {
      "[": () => pick(prevCut, true),
      "]": () => pick(nextCut, true),
    },
    itemKeys: { delete: () => { if (sel !== null) remove(sel); } },
    player: {
      badge: current >= 0 ? "Passage retiré" : "",
      markers,
      cuts: bands,
      oncutedit: (i, s, e) => commit(setCutAt(draft, i, { start_ms: s, end_ms: e }, durationMs), s),
      oncutcreate: removeRange,
      contextItems: timelineCtx,
    },
  }));
</script>

{#snippet head()}
  <span class="cut-n">{draft.length}{draft.length > 0 ? `, −${describeLength(removedMs(draft))}` : ""}</span>
  <label class="cut-skip" title="Sauter les passages retirés pendant la lecture">
    <Switch checked={skip} onchange={(v) => (skip = v)} label="Sauter les passages retirés pendant la lecture" />
    <span>Sauter</span>
  </label>
{/snippet}

{#snippet edit()}
  {#if sel !== null && draft[sel]}
    {@const i = sel}
    {@const c = draft[i]}
    <EditPanel title="Passage retiré" aside="−{describeLength(c.end_ms - c.start_ms)}, il restera {ts(finalMs).slice(0, 8)}" onclose={() => stage.close()}>
      <div class="ep-line">
        <TimeEdit label="Début" of="du passage {i + 1}" ms={c.start_ms} {frameMs} onset={(ms) => setEdge(i, "start", ms)} onhere={() => setEdge(i, "start", now())} />
        <span class="ep-gap"></span>
        <TimeEdit label="Fin" of="du passage {i + 1}" ms={c.end_ms} {frameMs} onset={(ms) => setEdge(i, "end", ms)} onhere={() => setEdge(i, "end", now())} />
      </div>
      <p class="ep-text">{NOTE}</p>
      {#snippet foot()}
        <Button size="sm" variant="secondary" title="3 s avant, le raccord, 3 s après" onclick={() => playJoin(i)}>Lire le raccord</Button>
        <Button size="sm" variant="ghost" disabled={c.start_ms === 0} title="Étendre le passage jusqu'au début de la vidéo" onclick={() => setEdge(i, "start", 0)}>Dès le début</Button>
        <Button size="sm" variant="ghost" disabled={c.end_ms >= durationMs} title="Étendre le passage jusqu'à la fin de la vidéo" onclick={() => setEdge(i, "end", durationMs)}>Jusqu'à la fin</Button>
        <span class="ep-gap"></span>
        <Button size="sm" variant="ghost" title="Garder ce passage dans la vidéo (Suppr)" onclick={() => remove(i)}>Garder</Button>
      {/snippet}
    </EditPanel>
  {/if}
{/snippet}

{#snippet tune()}
  <EditPanel title="Toutes les coupes" aside="Durée finale {ts(finalMs).slice(0, 8)} sur {ts(durationMs).slice(0, 8)}" onclose={() => stage.close()}>
    <div class="ep-line">
      <Button size="sm" variant="secondary" title="Retirer tout ce qui précède l'image affichée" onclick={() => fromStart()}>Retirer du début jusqu'ici</Button>
      <Button size="sm" variant="secondary" title="Retirer tout ce qui suit l'image affichée" onclick={() => toEnd()}>Retirer d'ici à la fin</Button>
    </div>
    <p class="ep-text">{NOTE}</p>
    {#snippet foot()}
      <span class="ep-gap"></span>
      <Button size="sm" variant="ghost" disabled={draft.length === 0} title="Ne plus rien retirer (annulable)" onclick={() => commit([])}>Tout garder</Button>
    {/snippet}
  </EditPanel>
{/snippet}

<!-- Actions d'un passage : menu de la frise (`at` = instant cliqué) et menu de la liste (`at` = image affichée). -->
{#snippet cutItems(i: number, at: number, here: string, act: (fn: () => void) => void)}
  <MenuItem onclick={() => act(() => pick(i, true))}><ArrowLeftToLine class="ico-sm shrink-0" /> Aller au début</MenuItem>
  <MenuItem onclick={() => act(() => { pick(i, false); stage.seek(draft[i].end_ms); })}><ArrowRightToLine class="ico-sm shrink-0" /> Aller à la fin</MenuItem>
  <MenuItem title="3 s avant, le raccord, 3 s après" onclick={() => act(() => playJoin(i))}><Play class="ico-sm shrink-0" /> Lire le raccord</MenuItem>
  <MenuSeparator />
  <MenuItem title={ts(at)} onclick={() => act(() => setEdge(i, "start", at))}><ArrowLeftToLine class="ico-sm shrink-0" /> Mettre le début {here}</MenuItem>
  <MenuItem title={ts(at)} onclick={() => act(() => setEdge(i, "end", at))}><ArrowRightToLine class="ico-sm shrink-0" /> Mettre la fin {here}</MenuItem>
  <MenuSeparator />
  <MenuItem danger title="Annulable (Ctrl+Z)" onclick={() => act(() => remove(i))}><Trash2 class="ico-sm shrink-0" /> Garder ce passage</MenuItem>
{/snippet}

{#snippet timelineCtx(t: TimelineTarget, act: (fn: () => void) => void)}
  {#if t.kind === "cut"}
    {@render cutItems(t.index, Math.round(t.ms), t.atHead ? "à l'image affichée" : "ici", act)}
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

<style>
  .cut-n { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .cut-skip { flex: none; display: inline-flex; align-items: center; gap: var(--sp-2); }
</style>
