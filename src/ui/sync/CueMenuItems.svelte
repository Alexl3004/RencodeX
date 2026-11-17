<!--
  CueMenuItems — actions d'une réplique, partagées par le menu de la liste (CueList) et celui de la frise (clic droit
  sur une réplique) : mêmes libellés, mêmes règles. Les opérations du `syncStore` portent sur la réplique
  sélectionnée : `run` la sélectionne, ferme le menu puis exécute l'action (son message d'erreur éventuel est
  affiché par l'appelant). Toutes les modifications sont annulables (Ctrl+Z).
-->
<script lang="ts">
  import { ArrowLeftToLine, ArrowRightToLine, ChevronsLeft, ChevronsRight, Copy, Crosshair, Merge, Play, Scissors, Trash2 } from "@lucide/svelte";
  import { MenuItem, MenuSeparator } from "#components/base";
  import { appLog } from "#lib/stores/app/appLog";
  import { notice } from "#lib/stores/app/notice.svelte";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { formatTimestamp } from "#lib/subtitles/syncModel";

  let { sync, index, run, ongo }: {
    sync: SyncStore;
    index: number;
    /** Sélectionne la réplique, ferme le menu et exécute `fn` (qui peut renvoyer un message d'erreur). */
    run: (fn: (index: number) => string | null | void) => void;
    /** « Aller à la réplique » (l'appelant l'ouvre dans sa liste) ; absent = déplacement simple. */
    ongo?: (index: number) => void;
  } = $props();

  const NUDGE_MS = 100;
  const cue = $derived(sync.currentTrack.cues[index] ?? null);
  const last = $derived(index + 1 >= sync.currentTrack.cues.length);
  const playheadInside = $derived(!!cue && sync.currentTimeMs > cue.startMs && sync.currentTimeMs < cue.endMs);
  const ts = (ms: number) => formatTimestamp(ms).replace(",", ".");

  function nudge(i: number, delta: number): string | null {
    const c = sync.currentTrack.cues[i];
    return c ? sync.setCueTimes(i, c.startMs + delta, c.endMs + delta) : null;
  }
  async function copyText(i: number) {
    try {
      await navigator.clipboard.writeText(sync.currentTrack.cues[i]?.text ?? "");
      notice.show("Texte copié");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
      notice.show("Copie impossible : presse-papiers indisponible");
    }
  }
</script>

{#if cue}
  <MenuItem onclick={() => run((n) => (ongo ? ongo(n) : sync.setTimeMs(sync.currentTrack.cues[n].startMs)))}><Play class="ico-sm shrink-0" /> Aller à la réplique</MenuItem>
  <MenuItem title="Décale tout le sous-titre pour que cette réplique commence à l'image affichée" onclick={() => run(() => sync.syncOnSelectedCue())}>
    <Crosshair class="ico-sm shrink-0" /> Caler tout le sous-titre ici
  </MenuItem>
  <MenuSeparator />
  <MenuItem title="Image affichée : {ts(sync.currentTimeMs)}" onclick={() => run((n) => sync.setCueTimes(n, sync.currentTimeMs))}>
    <ArrowLeftToLine class="ico-sm shrink-0" /> Début à l'image affichée
  </MenuItem>
  <MenuItem title="Image affichée : {ts(sync.currentTimeMs)}" onclick={() => run((n) => sync.setCueTimes(n, undefined, sync.currentTimeMs))}>
    <ArrowRightToLine class="ico-sm shrink-0" /> Fin à l'image affichée
  </MenuItem>
  <MenuItem title="Avance la réplique de {NUDGE_MS} ms (début et fin)" onclick={() => run((n) => nudge(n, -NUDGE_MS))}>
    <ChevronsLeft class="ico-sm shrink-0" /> Avancer de {NUDGE_MS} ms
  </MenuItem>
  <MenuItem title="Retarde la réplique de {NUDGE_MS} ms (début et fin)" onclick={() => run((n) => nudge(n, NUDGE_MS))}>
    <ChevronsRight class="ico-sm shrink-0" /> Retarder de {NUDGE_MS} ms
  </MenuItem>
  <MenuItem disabled={!playheadInside} note={playheadInside ? undefined : "Image hors de la réplique"}
    onclick={() => run(() => sync.splitSelectedAtPlayhead())}>
    <Scissors class="ico-sm shrink-0" /> Couper à l'image affichée
  </MenuItem>
  <MenuItem disabled={last} note={last ? "Dernière réplique" : undefined} onclick={() => run(() => sync.mergeSelectedWithNext())}>
    <Merge class="ico-sm shrink-0" /> Fusionner avec la suivante
  </MenuItem>
  <MenuSeparator />
  <MenuItem onclick={() => run((n) => void copyText(n))}><Copy class="ico-sm shrink-0" /> Copier le texte</MenuItem>
  <MenuSeparator />
  <MenuItem danger title="Annulable (Ctrl+Z)" onclick={() => run(() => sync.deleteSelected())}><Trash2 class="ico-sm shrink-0" /> Supprimer</MenuItem>
{/if}
