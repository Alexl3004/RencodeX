<!--
  SubtitleStage — le sous-titre affiché, tel que le Studio le montre et le règle (commun à SubtitleDelayView et
  SubtitleSyncView, qui gardent chacun leur façon d'enregistrer) : rangée Texte, répliques de la liste, zone de réglage
  (réplique choisie, « Caler »), menus, touches. Chaque modification entre dans l'historique commun.
-->
<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import { Plus } from "@lucide/svelte";
  import { MenuItem } from "#components/base";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { describeDelay } from "#lib/audio/audioSyncModel";
  import type { AppFile } from "#lib/stores/types";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { rememberCues, useStage, type ToolDecl } from "#lib/sync/studioStage.svelte";
  import { recorder } from "#lib/sync/studioHistory.svelte";
  import type { TimelineTarget } from "#lib/sync/timelineModel";
  import CueEdit from "./CueEdit.svelte";
  import CueMenuItems from "./CueMenuItems.svelte";
  import SubtitleTune from "./SubtitleTune.svelte";

  let { file, sync, token, ready, delayMs, savedMs, onset, series = null, resumeMs = null, decl }: {
    file: AppFile;
    sync: SyncStore;
    /** Clé de la piste : ses étapes quittent l'historique avec elle. */
    token: string;
    /** Répliques lues et modifiables. */
    ready: boolean;
    delayMs: number;
    /** Décalage enregistré dans le fichier. */
    savedMs: number;
    onset: (ms: number) => void;
    series?: (() => void) | null;
    resumeMs?: number | null;
    /** Ce qui dépend de la vue : libellé, état, messages, enregistrement. */
    decl: Omit<ToolDecl, "id" | "edit" | "tune" | "delay" | "sync" | "selected" | "pick" | "player" | "host" | "quick" | "itemKeys">;
  } = $props();

  const stage = useStage();
  const frameMs = $derived(1000 / (file.fps && file.fps > 0 ? file.fps : 25));
  const tool = untrack(() => token);

  // ── Historique : décalage, échelle et cadence d'un bloc ; répliques par le store (frappes regroupées) ──
  interface Calage { offsetMs: number; scale: number; fpsPreset: string | null }
  const record = recorder<Calage>(
    stage.history, tool,
    () => ({ offsetMs: delayMs, scale: ready ? sync.scale : 1, fpsPreset: ready ? sync.fpsPreset : null }),
    (c) => { onset(c.offsetMs); if (ready) sync.restoreCalage(c); },
    (a, b) => a.offsetMs === b.offsetMs && a.scale === b.scale,
  );
  const cueStep = { tool, undo: () => sync.undo(), redo: () => sync.redo() };
  let seeded = false;
  $effect(() => {
    if (!ready || seeded) return;
    seeded = true;
    untrack(() => {
      stage.history.seed(Array(sync.undoDepth).fill(cueStep), Array(sync.redoDepth).fill(cueStep));
      sync.setStepListener(() => stage.history.did(cueStep));
    });
  });
  onDestroy(() => {
    sync.setStepListener(null);
    stage.history.drop(tool);
  });
  $effect(() => { if (ready) rememberCues(file.path, sync.currentTrack.cues); });

  const setDelay = (ms: number) => record(() => onset(ms), `${tool}:delay`);
  /** Exécute une méthode de calage du store ; affiche son erreur. `true` = appliquée. */
  function calage(fn: () => string | null): boolean {
    const error = record(() => {
      const e = fn();
      if (!e && sync.offsetMs !== delayMs) onset(sync.offsetMs);
      return e;
    });
    if (error) notice.show(error);
    return !error;
  }
  const reset = () => record(() => { if (ready && sync.scale !== 1) sync.setScale(1); onset(savedMs); });

  function pick(i: number, go: boolean) {
    sync.selectCue(i);
    const cue = sync.currentTrack.cues[i];
    if (go && cue) sync.setTimeMs(cue.startMs);
    stage.select("subtitle");
  }
  const say = (error: string | null) => { if (error) notice.show(error); return !error; };
  function newCue(at?: number) {
    if (at !== undefined) sync.setTimeMs(at);
    if (!say(sync.insertCueAtPlayhead())) return;
    stage.select("subtitle", true);
    void tick().then(() => document.querySelector<HTMLTextAreaElement>(".studio-frame .cue-text")?.focus());
  }

  const firstCueMs = $derived(sync.originalTrack.cues[0]?.startMs ?? 0);
  const scaled = $derived(ready && sync.scale !== 1);
  const badge = $derived([
    ready && sync.edited && "Modifié",
    scaled ? `Échelle ${sync.scale.toFixed(4)} · ${describeDelay(sync.offsetMs)}` : delayMs !== 0 && `Décalé · ${describeDelay(delayMs)}`,
  ].filter(Boolean).join(" · "));

  stage.register(() => ({
    id: "subtitle",
    ...decl,
    host: sync,
    sync: ready ? sync : null,
    edit: ready && sync.selectedCueIndex !== null ? edit : undefined,
    tune,
    delay: { ms: delayMs, set: setDelay },
    selected: sync.selectedCueIndex,
    pick,
    quick: [{ label: "Réplique", title: ready ? "Nouvelle réplique de 2 s à l'image affichée" : "Aucune réplique modifiable", key: "n", run: () => newCue(), disabled: !ready }],
    itemKeys: { delete: () => say(sync.deleteSelected()), s: () => say(sync.splitSelectedAtPlayhead()) },
    player: {
      resumeMs,
      startAtMs: firstCueMs > 0 ? Math.max(0, firstCueMs - 500) : null,
      overlay: ready ? sync.currentTrack : null,
      display: sync.display,
      badge,
      before: ready && (scaled || sync.offsetMs !== 0) ? sync.originalTrack.cues : null,
      after: ready ? sync.currentTrack.cues : null,
      onretime: ready ? (i, s, e) => say(sync.setCueTimes(i, s, e)) : undefined,
      contextItems: ready ? cueCtx : undefined,
    },
  }));
</script>

{#snippet edit()}
  <CueEdit {sync} {frameMs} oncalage={() => calage(() => sync.syncOnSelectedCue())} onclose={() => stage.close()} />
{/snippet}

{#snippet tune()}
  <SubtitleTune sync={ready ? sync : null} {series} run={calage} onreset={reset} canReset={delayMs !== savedMs || scaled} onclose={() => stage.close()} />
{/snippet}

{#snippet cueCtx(t: TimelineTarget, act: (fn: () => void) => void)}
  {#if t.kind === "cue"}
    <CueMenuItems {sync} index={t.index} oncalage={() => act(() => { sync.selectCue(t.index); calage(() => sync.syncOnSelectedCue()); })}
      run={(fn) => act(() => { sync.selectCue(t.index); say(fn(t.index) ?? null); })} />
  {:else if t.kind === "empty"}
    <MenuItem value="N" onclick={() => act(() => newCue(t.ms))}><Plus class="ico-sm shrink-0" /> Nouvelle réplique ici</MenuItem>
  {/if}
{/snippet}
