<!--
  StudioFrame — le Studio sur UN SEUL écran : une vidéo, une liste, une frise, tous les outils actifs en même temps
  (#lib/sync/studioStage). Rien ne change de place quand on passe d'une réplique à un chapitre ou à une coupe.
    · Outils montés ensemble : piste audio écoutée, sous-titre affiché (ou sous-titre à ajouter), chapitres, coupes.
      Ils ne dessinent rien ici : ils déclarent leurs données, leurs réglages et leurs touches à la scène.
    · À droite, la liste unique (StudioList : chapitres, répliques, passages retirés dans l'ordre de la vidéo) et, dessous,
      la zone de réglage à hauteur fixe : l'élément choisi, ou les outils d'une piste (« Caler », « Régler »).
    · Sous la vidéo, quatre commandes toujours là : Réplique, Chapitre, Début coupe, Fin coupe.
    · En bas, la frise sur toute la largeur ; à sa gauche, la piste écoutée ou affichée et son décalage.
    · Barre de tête : UN historique (Ctrl+Z / Ctrl+Y) et UN « Appliquer » pour tout ; s'il faut écrire un nouveau fichier
      de sous-titre, « Appliquer » demande d'abord où.
    · Un seul écouteur clavier, ici. Une demande extérieure (`syncView.open`) choisit la piste et ouvre ses outils.
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { Plus, Redo2, Undo2 } from "@lucide/svelte";
  import { Button, Field, Flyout, Menu, MenuSeparator, Note } from "#components/base";
  import "#components/menus/fileContext/fileContextMenu.css";
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { langName } from "#lib/stores/naming";
  import { syncView, syncRequestKey, type SyncRequest } from "#lib/stores/app/syncView.svelte";
  import { syncEntries, type SyncEntry } from "#lib/inspector/syncEntries";
  import { entryKeyOf, tabEntries } from "#lib/sync/studioModel";
  import { createStage, cuesFor, provideStage, type Lane, type LaneId, type QuickAction, type ToolDecl, type ToolId } from "#lib/sync/studioStage.svelte";
  import { createWaveformLoader } from "#lib/sync/waveformLoader.svelte";
  import type { WaveView } from "#lib/sync/waveform";
  import type { TimelineTarget } from "#lib/sync/timelineModel";
  import { listenTrackFor, rememberListenTrack } from "#lib/sync/listenTrack";
  import { webViewCanPlay } from "#lib/subtitles/videoStore.svelte";
  import { chapterLabel, effectiveChapters, relinkChapters } from "#lib/stores/encoding/chapterEdits";
  import { normalizeCuts } from "#lib/sync/cutModel";
  import { clock, rowOf, stepRow, studioRows, trackOptions, type RowKind, type StudioRow } from "#lib/sync/studioRows";
  import { clampDelayMs } from "#lib/audio/audioSyncModel";
  import { playerVolume, VOLUME_STEP } from "#lib/stores/app/playerVolume.svelte";
  import { bindingEquals, eventKey, shortcutsStore, SUBTITLE_MODAL_GROUP, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { isEditableTarget, viewKeyTarget } from "#lib/ui/focusZones";
  import SubtitlesTab from "#components/inspector/SubtitlesTab.svelte";
  import SyncShell from "./SyncShell.svelte";
  import StudioPlayer from "./StudioPlayer.svelte";
  import StudioList from "./StudioList.svelte";
  import CueTools from "./CueTools.svelte";
  import TrackHead from "./TrackHead.svelte";
  import ExternalAudioPanel from "./ExternalAudioPanel.svelte";
  import AudioSyncView from "./AudioSyncView.svelte";
  import SubtitleDelayView from "./SubtitleDelayView.svelte";
  import SubtitleSyncView from "./SubtitleSyncView.svelte";
  import StudioChaptersView from "./StudioChaptersView.svelte";
  import StudioCutView from "./StudioCutView.svelte";

  let { file, onclose }: { file: AppFile; onclose: () => void } = $props();

  const stage = createStage();
  provideStage(stage);
  const video = stage.video;
  const durationMs = $derived(Math.round(file.duration_secs * 1000));

  const mp4 = $derived(encoder.container === "mp4");

  // ── Pistes du fichier ──
  const entries = $derived(syncEntries(file, encoder.trackEdits[file.path], langName));
  const audioEntries = $derived(tabEntries(entries, "audio"));
  const subEntries = $derived(tabEntries(entries, "subtitle"));
  const audioStreams = $derived(file.streams.filter((s) => s.codec_type === "audio"));
  const rankOfStream = (index: number) => audioStreams.findIndex((s) => s.index === index);

  // ── Sélection initiale : la demande qui a ouvert le Studio ──
  const TOOL_OF: Record<SyncRequest["kind"], ToolId | null> = {
    audio: "audio", subtitle: "subtitle", external: "subtitle", download: "subtitle", add: null, cut: "cut", chapters: "chapters", player: null,
  };
  const first = untrack(() => (syncView.current?.path === file.path ? syncView.current : null));
  stage.listenRank = untrack(() =>
    first?.kind === "audio" ? Math.max(0, rankOfStream(first.streamIndex)) : listenTrackFor(file.path, audioStreams.length),
  );
  const isSubReq = (r: SyncRequest | null): r is SyncRequest => !!r && (r.kind === "subtitle" || r.kind === "external" || r.kind === "download");
  let subReq = $state<SyncRequest | null>(untrack(() =>
    isSubReq(first) ? first : (syncView.lastFor(file.path, "subtitle") ?? tabEntries(syncEntries(file, encoder.trackEdits[file.path], langName), "subtitle")[0]?.request ?? null),
  ));
  /** « + Piste » : volet d'ajout. */
  let addOpen = $state(untrack(() => first?.kind === "add"));
  const openFor = (r: SyncRequest) => { const id = TOOL_OF[r.kind]; if (id) stage.tune(id, true); };
  if (first) openFor(first);

  // Demande extérieure (inspecteur, « Prévisualiser » d'un résultat…) : piste choisie et outil sélectionné.
  let lastKey = first ? syncRequestKey(first) : "";
  $effect(() => {
    const r = syncView.current;
    if (!r || r.path !== file.path) return;
    const k = syncRequestKey(r);
    if (k === lastKey) return;
    lastKey = k;
    untrack(() => {
      if (r.kind === "audio") pickListen(Math.max(0, rankOfStream(r.streamIndex)));
      if (isSubReq(r)) subReq = r;
      addOpen = r.kind === "add";
      openFor(r);
    });
  });

  function pickListen(rank: number) {
    stage.listenRank = rank;
    rememberListenTrack(file.path, rank);
  }
  const audioStreamIndex = $derived(audioStreams[stage.listenRank]?.index ?? null);

  // ── Lecteur : ouvert une fois, piste audio = piste écoutée ──
  onMount(() => { void video.open(file.path, webViewCanPlay, { audioIndex: stage.listenRank }); });
  onDestroy(() => {
    stage.syncHosts([]);
    waves.dispose();
    void video.close();
  });
  $effect(() => {
    const want = stage.listenRank;
    if (audioStreams.length === 0 || video.status !== "ready") return;
    untrack(() => {
      if (want === video.audioIndex) return;
      const at = stage.host.currentTimeMs;
      void video.changeAudioTrack(want).then(() => video.seekReal(at));
    });
  });

  // ── Outils déclarés ──
  const tools = $derived(stage.tools);
  const sub = $derived(stage.tool("subtitle"));
  const aud = $derived(stage.tool("audio"));
  const chap = $derived(stage.tool("chapters"));
  const cut = $derived(stage.tool("cut"));
  const panelTool = $derived(stage.panel ? stage.tool(stage.panel.tool) : null);
  const panel = $derived(stage.panel?.tune ? panelTool?.tune : panelTool?.edit);
  $effect(() => { stage.syncHosts(tools.flatMap((t) => (t.host ? [t.host] : []))); });

  // ── Forme d'onde de la piste écoutée ──
  const waves = createWaveformLoader();
  $effect(() => { void waves.load(file.path, audioStreams.length > 0 ? video.audioIndex : null, audioStreams.length, file.duration_secs); });
  const wave = $derived<WaveView>({ peaks: waves.peaks, loading: waves.loading, progress: waves.progress, error: waves.error, level: waves.level, offsetMs: aud?.waveOffsetMs ?? 0 });
  // La partie visible d'abord : l'onde suit la tête de lecture pendant que le reste du fichier est parcouru.
  $effect(() => {
    const at = stage.host.currentTimeMs - (aud?.waveOffsetMs ?? 0);
    untrack(() => waves.focus(at));
  });

  // ── Rangées : chaque outil apporte la sienne ; valeurs enregistrées tant qu'un outil n'est pas prêt ──
  const savedChapters = $derived(
    relinkChapters(effectiveChapters(file), file.duration_secs).map((c, i) => ({ startMs: c.start_secs * 1000, endMs: c.end_secs * 1000, title: chapterLabel(c.title, i) })),
  );
  const savedCuts = $derived(normalizeCuts(file.cuts, durationMs).map((c) => ({ startMs: c.start_ms, endMs: c.end_ms })));
  const cached = $derived(cuesFor(file.path));
  const chapters = $derived(chap?.player?.chapters ?? savedChapters);
  const cuts = $derived(cut?.player?.cuts ?? savedCuts);
  const cues = $derived(sub?.sync?.currentTrack.cues ?? (sub?.loading ? cached : null));
  /** Élément choisi d'un outil, tant que la zone de réglage est à lui (une réplique le reste pendant un calage). */
  const chosen = (t: ToolDecl | null): number | null => {
    if (!t || !stage.panel) return null;
    const own = stage.panel.tool === t.id && !stage.panel.tune;
    const calage = t.id === "subtitle" && stage.panel.tune && (stage.panel.tool === "subtitle" || stage.panel.tool === "audio");
    return own || calage ? (t.selected ?? null) : null;
  };

  const player = $derived.by(() => {
    const sp = sub?.player;
    const ap = aud?.player;
    const cp = chap?.player;
    const kp = cut?.player;
    return {
      resumeMs: sp?.resumeMs ?? ap?.resumeMs ?? null,
      startAtMs: sp?.startAtMs ?? 0,
      overlay: sp?.overlay ?? null,
      display: sp?.display,
      badge: [cp?.badge && stage.panel?.tool === "chapters" ? cp.badge : "", kp?.badge, ap?.badge, sp?.badge].filter(Boolean).join(" · "),
      before: sp?.before ?? null,
      after: cues,
      selected: chosen(sub),
      onpick: sub?.pick ? (i: number) => sub.pick?.(i, false) : undefined,
      onretime: sp?.onretime,
      audioDelayMs: ap?.audioDelayMs ?? null,
      markers: [...(ap?.markers ?? []), ...(kp?.markers ?? [])],
      chapters,
      selectedChapter: chosen(chap),
      onchapterpick: (i: number) => chap?.pick?.(i, false),
      onchapteredit: cp?.onchapteredit,
      cuts,
      selectedCut: chosen(cut),
      oncutpick: (i: number) => cut?.pick?.(i, false),
      oncutedit: kp?.oncutedit,
      oncutcreate: kp?.oncutcreate,
    };
  });

  const lanes = $derived.by((): Lane[] => {
    const on = stage.panel?.tool;
    return [
      { id: "audio", active: on === "audio", empty: audioEntries.length ? undefined : "Aucune piste audio" },
      { id: "subtitle", active: on === "subtitle", empty: cues ? undefined : sub?.loading ? "Chargement des répliques…" : sub ? "Répliques illisibles" : "Aucun sous-titre" },
      { id: "chapters", active: on === "chapters", empty: "Aucun chapitre" },
      { id: "cut", active: on === "cut", empty: "Aucun passage retiré" },
    ];
  });

  // ── Liste unique ──
  let query = $state("");
  let hideCues = $state(false);
  const rows = $derived(studioRows({ cues, chapters, cuts, query, hideCues }));
  const toolOfRow = (kind: RowKind) => (kind === "cue" ? sub : kind === "chapter" ? chap : cut);
  const selectedRow = $derived.by(() => {
    for (const kind of ["cue", "chapter", "cut"] as const) {
      const i = rowOf(rows, kind, chosen(toolOfRow(kind)));
      if (i >= 0) return i;
    }
    return -1;
  });
  const nowRow = $derived.by(() => {
    const t = stage.host.currentTimeMs;
    return rows.findIndex((r) => r.kind === "cue" && t >= r.startMs && t < r.endMs);
  });
  const pickRow = (r: StudioRow, go: boolean) => {
    const t = toolOfRow(r.kind);
    if (t?.pick) t.pick(r.index, go);
    else if (go) stage.seek(r.startMs);
  };
  function step(dir: 1 | -1) {
    const r = rows[stepRow(rows, selectedRow, dir, stage.host.currentTimeMs)];
    if (r) pickRow(r, true);
  }
  let rowMenu = $state<{ x: number; y: number; target: TimelineTarget; title: string } | null>(null);
  function openRowMenu(at: { x: number; y: number }, r: StudioRow) {
    pickRow(r, false);
    const ms = stage.host.currentTimeMs;
    const title = r.kind === "cue" ? `Réplique ${r.index + 1}` : r.kind === "chapter" ? `Chapitre ${r.index + 1}` : `Passage retiré ${r.index + 1}`;
    rowMenu = { ...at, title, target: r.kind === "cue" ? { kind: "cue", index: r.index, ms } : { kind: r.kind, index: r.index, ms, atHead: true } };
  }
  /** Exécute l'action PUIS ferme le menu (la cible disparaît avec lui). */
  function rowAct(fn: () => void) { try { fn(); } finally { rowMenu = null; } }

  // ── Commandes sous la vidéo : toujours les quatre mêmes ──
  const NO_CUE: QuickAction = { label: "Réplique", title: "Aucun sous-titre affiché", key: "n", run: () => {}, disabled: true };
  const quick = $derived([...(sub?.quick ?? [NO_CUE]), ...(chap?.quick ?? []), ...(cut?.quick ?? [])]);

  // ── Appliquer / Annuler : toutes les modifications en attente ──
  const pending = $derived(tools.filter((t) => t.dirty && t.apply));
  const form = $derived(pending.find((t) => t.form)?.form ?? null);
  let applyOpen = $state(false);
  let applying = $state(false);
  $effect(() => { if (!form) applyOpen = false; });
  /** Écrit tout. Un nouveau fichier de sous-titre passe en premier : s'il échoue, rien d'autre n'est appliqué. */
  async function applyAll() {
    if (pending.length === 0 || applying) return;
    if (form && !applyOpen) { applyOpen = true; return; }
    if (form?.blocked) { notice.show(form.blocked); return; }
    const list = [...pending].sort((a, b) => Number(!!b.form) - Number(!!a.form));
    applying = true;
    try {
      for (const t of list) if (!(await t.apply?.())) return;
    } finally {
      applying = false;
    }
    if (list.length > 1) notice.show(`Modifications appliquées : ${list.map((t) => t.label.toLowerCase()).join(", ")}.`);
    onclose();
  }
  async function confirmDiscard(): Promise<boolean> {
    const text = "Abandonner les modifications en cours (répliques, décalages, chapitres, coupes) ?";
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Studio", kind: "warning" });
    } catch {
      return window.confirm(text);
    }
  }
  async function cancelAll() {
    if (pending.length > 0 && !(await confirmDiscard())) return;
    for (const t of tools) t.discard?.();
    onclose();
  }

  // ── Pistes : choix à gauche de la frise ──
  const listenKey = $derived(audioStreamIndex !== null ? `audio:${audioStreamIndex}` : "");
  const fileName = (p: string) => p.split(/[\\/]/).pop() ?? p;
  const audioOptions = $derived(trackOptions(audioEntries));
  const subOptions = $derived([
    ...trackOptions(subEntries),
    ...(subReq?.kind === "download" ? [{ value: "download", label: `À ajouter · ${subReq.result?.file_name ?? fileName(subReq.srtPath ?? "")}` }] : []),
  ]);
  const subtitleKey = $derived(subReq?.kind === "download" ? "download" : subReq ? (entryKeyOf(subReq) ?? "") : "");
  function openAudio(key: string) {
    const e = audioEntries.find((x) => x.key === key);
    if (e?.request.kind === "audio") pickListen(Math.max(0, rankOfStream(e.request.streamIndex)));
  }
  function openSubtitle(key: string) {
    const e = subEntries.find((x) => x.key === key);
    if (!e) return;
    const keep = stage.panel;
    subReq = e.request;
    lastKey = syncRequestKey(e.request); // choix fait ici : la zone de réglage reste où elle est
    syncView.open(e.request);
    if (keep?.tool === "subtitle" && !keep.tune) stage.close();
  }
  /** Échap : abandonne un geste commencé, ferme la zone de réglage, puis quitte le Studio. */
  function back(): boolean {
    for (const t of tools) if (t.escape?.()) return true;
    if (!stage.panel) return false;
    stage.close();
    return true;
  }
  const notes = $derived(tools.flatMap((t) => (t.note ? [t.note] : [])));

  // ── Clavier ──
  let playerRef = $state<ReturnType<typeof StudioPlayer> | null>(null);
  const jump = (ms: number) => stage.seek(Math.min(durationMs, Math.max(0, stage.host.currentTimeMs + ms)));
  /** Piste réglée par Maj ou Ctrl + ← / → : celle dont les outils sont ouverts, sinon le sous-titre. */
  function nudge(ms: number) {
    const d = (stage.panel?.tool === "audio" ? aud : (sub ?? aud))?.delay;
    if (d && !d.disabled) d.set(clampDelayMs(d.ms + ms));
  }
  const SHORTCUTS: Partial<Record<ShortcutId, () => void>> = {
    "sub-play-pause": () => playerRef?.toggle(),
    "sub-back-5s": () => jump(-5000),
    "sub-forward-5s": () => jump(5000),
    "sub-volume-up": () => playerVolume.step(VOLUME_STEP),
    "sub-volume-down": () => playerVolume.step(-VOLUME_STEP),
    "sub-mute": () => playerVolume.toggleMute(),
    "sub-seek-start": () => stage.seek(0),
    "sub-seek-end": () => stage.seek(Math.max(0, durationMs - 2000)),
    "sub-offset-minus-100": () => nudge(-100),
    "sub-offset-plus-100": () => nudge(100),
    "sub-offset-minus-1s": () => nudge(-1000),
    "sub-offset-plus-1s": () => nudge(1000),
    "sub-undo": () => void stage.history.undo(),
    "sub-redo": () => void stage.history.redo(),
    "sub-add": () => void applyAll(),
    "sub-save": () => sub?.save?.(),
  };
  const HELP = (Object.keys(SHORTCUTS) as ShortcutId[]).filter((id) => id !== "sub-mute");
  const KEYS: [string, string][] = [
    ["Nouvelle réplique", "N"], ["Nouveau chapitre", "M"], ["Début, fin d'une coupe", "I  O"], ["Ligne précédente, suivante", "↑  ↓"],
    ["Image précédente, suivante", ",  ."], ["Couper à l'image affichée", "S"], ["Supprimer l'élément choisi", "Suppr"],
    ["Chapitre précédent, suivant", "Page ↑  ↓"], ["Coupe précédente, suivante", "[  ]"], ["Fermer le réglage", "Échap"],
  ];

  function plainKey(e: KeyboardEvent): (() => void) | undefined {
    const k = e.key.toLowerCase();
    const q = quick.find((x) => x.key === k);
    if (q) return () => { if (!q.disabled) q.run(e.shiftKey); };
    if (e.shiftKey && k.length > 1) return undefined; // Maj + flèches : raccourcis réglables
    const own = stage.panel && !stage.panel.tune ? panelTool?.itemKeys?.[k] : undefined;
    if (own && panelTool?.edit) return own;
    if (k === "arrowup" || k === "arrowdown") return () => step(k === "arrowup" ? -1 : 1);
    if (k === "," || k === ".") return () => playerRef?.stepFrame(k === "," ? -1 : 1);
    return tools.map((t) => t.keys?.[k]).find(Boolean);
  }
  function onKeydown(e: KeyboardEvent) {
    if (shortcutsStore.capturing || (e.repeat && e.key === "Enter")) return;
    const root = document.querySelector<HTMLElement>(".studio-frame");
    const zone = viewKeyTarget(e.target, root);
    if (!zone.owns) return;
    const el = e.target as HTMLElement | null;
    const typing = isEditableTarget(el);
    const ctrl = e.ctrlKey || e.metaKey;
    if (typing && (!ctrl || e.key.startsWith("Arrow"))) return;
    // Texte d'une réplique : chaque frappe est déjà dans l'historique commun ; un autre champ garde le sien.
    if (typing && /^[zy]$/i.test(e.key) && !el?.classList.contains("cue-text")) return;
    const arrows = e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End";
    if (!ctrl && arrows && el?.closest?.("[role='slider'], [role='radiogroup'], [role='combobox'], [role='tablist']")) return;
    // Espace : lecture, sauf sur un bouton atteint au clavier (il doit pouvoir s'activer).
    if (e.key === " " && el?.closest?.("button:focus-visible, [role='switch']:focus-visible") && !el.closest(".sl-row")) return;
    let run = ctrl || e.altKey ? undefined : plainKey(e);
    if (!run && ctrl && e.shiftKey && e.key.toLowerCase() === "z") run = () => void stage.history.redo();
    if (!run) {
      const pressed = { ctrl, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) };
      const hit = shortcutsStore.shortcuts.find((sc) => sc.group === SUBTITLE_MODAL_GROUP && bindingEquals(sc.binding, pressed));
      run = hit && SHORTCUTS[hit.id];
    }
    if (!run) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!zone.inside) root?.focus({ preventScroll: true });
    run();
  }
  onMount(() => {
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });
</script>

{#snippet headActions()}
  <Button size="sm" variant="ghost" class="sf-ico" disabled={!stage.history.canUndo} aria-label="Annuler la dernière modification" title="Annuler la dernière modification (Ctrl+Z)" onclick={() => stage.history.undo()}><Undo2 class="ico" aria-hidden="true" /></Button>
  <Button size="sm" variant="ghost" class="sf-ico" disabled={!stage.history.canRedo} aria-label="Rétablir" title="Rétablir (Ctrl+Y)" onclick={() => stage.history.redo()}><Redo2 class="ico" aria-hidden="true" /></Button>
{/snippet}

{#snippet applyActions()}
  <Button size="sm" variant="ghost" onclick={() => void cancelAll()} title="Abandonner toutes les modifications en cours et revenir à la file">Annuler</Button>
  {#if form}
    <Flyout label={form.title} variant="primary" placement="bottom-end" width={400} triggerClass="sf-apply" bind:open={applyOpen}>
      {#snippet trigger()}Appliquer ({pending.length}){/snippet}
      <h3 class="sf-form-title">{form.title}</h3>
      {@render form.body()}
      {#if form.blocked}<Note tone="warn">{form.blocked}</Note>{/if}
      <div class="sf-form-foot">
        {#if sub?.save}<Button size="sm" variant="ghost" title="Écrire le sous-titre sans l'ajouter au fichier (Ctrl+S)" onclick={() => sub?.save?.()}>Enregistrer seulement</Button>{/if}
        <span class="sf-gap"></span>
        <Button size="sm" variant="primary" busy={applying} disabled={!!form.blocked} onclick={() => void applyAll()}>{form.action}</Button>
      </div>
    </Flyout>
  {:else}
    <Button size="sm" variant="primary" class="sf-apply" disabled={pending.length === 0} busy={applying} onclick={() => void applyAll()}
      title={pending.length ? `Écrire : ${pending.map((t) => t.label.toLowerCase()).join(", ")} (Ctrl+Entrée)` : "Aucune modification en attente"}>
      Appliquer{pending.length > 0 ? ` (${pending.length})` : ""}
    </Button>
  {/if}
{/snippet}

{#snippet extraHelp()}
  <ul class="sf-keys">
    {#each KEYS as [label, keys] (label)}
      <li><span>{label}</span><span class="kbd-group">{#each keys.split("  ") as k (k)}<kbd class="kbd">{k}</kbd>{/each}</span></li>
    {/each}
  </ul>
{/snippet}

{#snippet column()}
  <div class="sf-head">
    <Field size="sm" type="search" class="sf-search" placeholder="Rechercher" aria-label="Rechercher une réplique ou un chapitre" bind:value={query} />
    <CueTools sync={sub?.sync ?? null} mp4={mp4} {query} bind:hideCues />
  </div>
  {#each notes as n (n)}<div class="sf-note"><Note tone="warn">{n}</Note></div>{/each}
  <StudioList {rows} selected={selectedRow} now={nowRow} onpick={pickRow} oncontext={openRowMenu} empty={nothing} />
  <div class="sf-panel">
    {#if panel}{@render panel()}{:else}<p class="sf-hint">Choisissez une ligne ou un élément de la frise : il se règle ici.</p>{/if}
  </div>
{/snippet}

{#snippet nothing()}
  {#if query}
    <span>Rien ne correspond à cette recherche.</span>
  {:else if sub?.loading}
    <span>Chargement des répliques…</span>
  {:else}
    <span>{sub ? "Ni réplique lisible, ni chapitre, ni coupe." : "Ce fichier n'a ni sous-titre, ni chapitre, ni coupe."}</span>
    {#if !sub}<Button size="sm" variant="secondary" onclick={() => (addOpen = true)}>Ajouter une piste…</Button>{/if}
  {/if}
{/snippet}

{#snippet commands()}
  {#each quick as q (q.key)}
    <Button size="sm" variant="secondary" disabled={q.disabled} aria-pressed={q.active === undefined ? undefined : q.active} title="{q.title} ({q.key.toUpperCase()})" onclick={(e) => q.run(e.shiftKey)}>
      {q.label}<kbd class="kbd">{q.key.toUpperCase()}</kbd>
    </Button>
  {/each}
{/snippet}

{#snippet heads(id: LaneId)}
  {@const tuning = !!stage.panel?.tune && stage.panel.tool === id}
  {#if id === "audio"}
    <TrackHead label="Audio" what="l'audio" options={audioOptions} value={listenKey} onpick={openAudio} none="Aucune piste audio" delay={aud?.delay} open={tuning} ontune={() => stage.tune("audio")} />
  {:else if id === "subtitle"}
    <TrackHead label="Texte" what="les sous-titres" options={subOptions} value={subtitleKey} onpick={openSubtitle} none="Aucun sous-titre" delay={sub?.delay} open={tuning} ontune={() => stage.tune("subtitle")} />
  {:else}
    {@const t = id === "chapters" ? chap : cut}
    <span class="sf-lane">{id === "chapters" ? "Chapitres" : "Coupes"}</span>
    <span class="sf-lane-info">{@render t?.head?.()}</span>
    <Button size="sm" variant="ghost" aria-pressed={tuning} title={id === "chapters" ? "Régler tous les chapitres" : "Régler toutes les coupes"} onclick={() => stage.tune(id)}>Régler</Button>
  {/if}
{/snippet}

{#snippet addTrack()}
  <Flyout label="Ajouter une piste" variant="ghost" placement="top-start" width={420} bind:open={addOpen}>
    {#snippet trigger()}<Plus class="ico-sm" aria-hidden="true" />Piste{/snippet}
    <div class="sf-add">
      <SubtitlesTab {file} />
      <ExternalAudioPanel {file} editable={file.status === "ready"} />
    </div>
  </Flyout>
{/snippet}

<!-- Clic droit sur la frise : actions de l'élément visé, ou de la rangée visée (toutes sur la règle). -->
{#snippet ctx(t: TimelineTarget, act: (fn: () => void) => void)}
  {@const sc = sub?.player?.contextItems}
  {@const ac = aud?.player?.contextItems}
  {@const cc = chap?.player?.contextItems}
  {@const kc = cut?.player?.contextItems}
  {#if t.kind === "cue"}
    {#if sc}{@render sc(t, act)}{/if}
  {:else if t.kind === "cut"}
    {#if kc}{@render kc(t, act)}{/if}
  {:else if t.kind === "chapter"}
    {#if cc}{@render cc(t, act)}{/if}
  {:else if t.kind === "marker"}
    {#if ac}{@render ac(t, act)}{/if}
  {:else if t.lane === "subtitle"}
    {#if sc}{@render sc(t, act)}{/if}
  {:else if t.lane === "audio"}
    {#if ac}{@render ac(t, act)}{/if}
  {:else if t.lane === "chapters"}
    {#if cc}{@render cc(t, act)}{/if}
  {:else if t.lane === "cut"}
    {#if kc}{@render kc(t, act)}{/if}
  {:else}
    {#if sc}{@render sc(t, act)}<MenuSeparator />{/if}
    {#if cc}{@render cc(t, act)}<MenuSeparator />{/if}
    {#if kc}{@render kc(t, act)}{/if}
  {/if}
{/snippet}

{#if rowMenu}
  {@const t = rowMenu.target}
  <Menu x={rowMenu.x} y={rowMenu.y} label={rowMenu.title} class="ctx-menu" onclose={() => (rowMenu = null)}>
    <div class="ctx-filename"><span class="truncate">{rowMenu.title}</span></div>
    <div class="ctx-detect-info">Image affichée : {clock(t.ms)}</div>
    <MenuSeparator />
    {@render ctx(t, rowAct)}
  </Menu>
{/if}

<SyncShell title="Studio" {file} class="studio-frame" help={HELP} {extraHelp} before={headActions} actions={applyActions} {onclose} onback={back}>
  <StudioPlayer
    {...player}
    bind:this={playerRef}
    host={stage.host}
    {video}
    path={file.path}
    {durationMs}
    fps={file.fps}
    bind:loop={stage.loop}
    {wave}
    {lanes}
    {commands}
    side={column}
    {heads}
    {addTrack}
    contextItems={ctx}
  />
  <!-- Outils : ils ne dessinent rien ici (tout passe par la scène), seulement leurs fenêtres. -->
  {#if audioStreamIndex !== null}
    {#key audioStreamIndex}<AudioSyncView {file} streamIndex={audioStreamIndex} {onclose} />{/key}
  {/if}
  {#if subReq}
    {#key syncRequestKey(subReq)}
      {#if subReq.kind === "subtitle"}
        <SubtitleDelayView {file} streamIndex={subReq.streamIndex} {onclose} />
      {:else if subReq.kind === "external"}
        <SubtitleDelayView {file} externalPath={subReq.externalPath} {onclose} />
      {:else if subReq.kind === "download"}
        <SubtitleSyncView {file} result={subReq.result} srtPath={subReq.srtPath} />
      {/if}
    {/key}
  {/if}
  <StudioChaptersView {file} />
  <StudioCutView {file} />
</SyncShell>

<style>
  :global(.btn.sf-ico) { width: var(--ctl-h-sm); padding: 0; justify-content: center; }
  :global(.btn.sf-apply) { min-width: 7rem; justify-content: center; }
  .sf-gap { flex: 1 1 0; }
  .sf-form-title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .sf-form-foot { display: flex; align-items: center; gap: var(--sp-3); }

  .sf-head { flex: none; display: flex; align-items: center; gap: var(--sp-1); height: var(--bar-h); padding: 0 var(--sp-4) 0 var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .sf-head :global(input.sf-search) { flex: 1 1 0; min-width: 0; margin-right: var(--sp-2); }
  .sf-note { flex: none; padding: var(--sp-3) var(--sp-4); border-bottom: 1px solid var(--color-border); }
  /* Hauteur fixe : la liste ne bouge pas quand le réglage change. */
  .sf-panel { flex: none; height: 11.25rem; background: var(--color-layer-2); border-top: 1px solid var(--color-border); }
  .sf-hint { display: grid; place-items: center; height: 100%; margin: 0; padding: 0 var(--sp-7); text-align: center; font-size: var(--fs-sm); color: var(--color-subtext); }

  .sf-lane { flex: none; font-weight: 600; color: var(--color-text); }
  .sf-lane-info { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: var(--sp-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .sf-add { display: flex; flex-direction: column; max-height: min(60vh, 30rem); overflow-y: auto; }

  .sf-keys { list-style: none; margin: 0; padding: 0; }
  .sf-keys li { display: flex; align-items: center; justify-content: space-between; min-height: 26px; border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
