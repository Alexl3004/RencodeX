<!--
  SubtitleTune — « Caler les sous-titres », dans la zone de réglage du Studio : la réplique choisie ramenée à l'image
  affichée (décalage), deux points (décalage + échelle, pour un sous-titre qui dérive), cadence (échelle), série.
  Calculs : SyncStore ; `run` enregistre chaque calage dans l'historique commun et affiche l'erreur éventuelle.
-->
<script lang="ts">
  import { Button, Select } from "#components/base";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { FPS_PRESETS, formatTimestamp, type TwoPointDraft } from "#lib/subtitles/syncModel";
  import { clock } from "#lib/sync/studioRows";
  import EditPanel from "./EditPanel.svelte";

  let { sync, series = null, run, onreset, canReset, onclose }: {
    /** `null` : sous-titre image ou illisible, seul le décalage se règle. */
    sync: SyncStore | null;
    /** « Appliquer à la série… » ; `null` = aucun autre fichier concerné. */
    series?: (() => void) | null;
    /** Exécute un calage ; `true` s'il a été appliqué. */
    run: (fn: () => string | null) => boolean;
    onreset: () => void;
    canReset: boolean;
    onclose: () => void;
  } = $props();

  const EMPTY: TwoPointDraft = { cueIndex: null, time: "" };
  let points = $state.raw<[TwoPointDraft, TwoPointDraft]>([EMPTY, EMPTY]);
  const chosen = $derived(sync?.selectedCueIndex ?? null);
  const setPoint = (n: number) => {
    if (!sync) return;
    const p: TwoPointDraft = { cueIndex: chosen, time: formatTimestamp(sync.currentTimeMs) };
    points = n === 0 ? [p, points[1]] : [points[0], p];
  };
  let at = $state.raw<[number, number]>([0, 0]);
  const fps = [{ value: "", label: "Cadence : inchangée" }, ...FPS_PRESETS.map((p) => ({ value: p.id as string, label: `${p.label} i/s` }))];
  function pickFps(id: string) {
    const p = FPS_PRESETS.find((x) => x.id === id);
    run(() => (p ? sync!.applyFpsPreset(p.from, p.to, p.id) : sync!.setScale(1)));
  }
  const pickFirst = "Choisissez d'abord une réplique dans la liste ou sur la frise";
</script>

<EditPanel title="Caler les sous-titres" {onclose}>
  {#snippet head()}
    <Button size="sm" variant="ghost" disabled={!series} title={series ? "Appliquer ce décalage au sous-titre équivalent des autres fichiers" : "Aucun autre fichier de la file n'a de sous-titre équivalent"} onclick={() => series?.()}>Appliquer à la série…</Button>
  {/snippet}
  <div class="ep-line">
    <Button size="sm" variant="secondary" disabled={chosen === null} title={chosen === null ? pickFirst : "Décale tout le sous-titre pour que la réplique choisie commence à l'image affichée"} onclick={() => run(() => sync!.syncOnSelectedCue())}>Caler la réplique ici</Button>
    <span class="ep-gap"></span>
    <Select size="sm" class="st-fps" aria-label="Correction de cadence" disabled={!sync} value={sync?.fpsPreset ?? ""} options={fps} onchange={pickFps} />
  </div>
  {#each points as p, n (n)}
    <div class="ep-line">
      <span class="ep-k">Point {n + 1}</span>
      <Button size="sm" variant="secondary" class="st-pt" disabled={chosen === null} title={chosen === null ? pickFirst : "Prendre la réplique choisie et l'image affichée"}
        onclick={() => { setPoint(n); at = n === 0 ? [sync!.currentTimeMs, at[1]] : [at[0], sync!.currentTimeMs]; }}>{p.cueIndex === null ? "Réplique choisie" : `Réplique ${p.cueIndex + 1}`}</Button>
      <span class="ep-v ep-cut">→ {p.cueIndex === null ? "image affichée" : clock(at[n], 3)}</span>
      {#if n === 1}
        <Button size="sm" variant="primary" disabled={points.some((x) => x.cueIndex === null)} title="Calculer le décalage et l'échelle d'après les deux points" onclick={() => { if (run(() => sync!.applyTwoPointSync(...points))) points = [EMPTY, EMPTY]; }}>Calculer</Button>
      {/if}
    </div>
  {/each}
  {#snippet foot()}
    <span class="ep-k ep-cut">{!sync ? "Le décalage se règle à gauche de la frise." : sync.scale !== 1 ? `Échelle ${sync.scale.toFixed(5).replace(".", ",")}` : "S'il dérive : deux répliques éloignées."}</span>
    <Button size="sm" variant="ghost" disabled={!canReset} title="Revenir au décalage enregistré, sans échelle" onclick={onreset}>Valeur du fichier</Button>
  {/snippet}
</EditPanel>

<style>
  :global(.st-fps) { width: 11.5rem; }
  :global(.btn.st-pt) { width: 7.5rem; }
</style>
