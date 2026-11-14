<!--
  SyncHost — affiche le calage demandé (`syncView`) dans la colonne centrale, à la place des vues et de la liste
  (restées montées et masquées : sélection et défilement conservés). L'inspecteur reste visible, sur le fichier calé.
  Fichier retiré de la file pendant le calage → retour à la file. Un autre calage demandé remplace le premier
  (sa session est conservée).
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { spaceOf } from "#lib/stores/app/spacesModel";
  import { syncRequestKey, syncView } from "#lib/stores/app/syncView.svelte";
  import AudioSyncView from "./AudioSyncView.svelte";
  import SubtitleDelayView from "./SubtitleDelayView.svelte";
  import SubtitleSyncView from "./SubtitleSyncView.svelte";
  import PlayerView from "#components/player/PlayerView.svelte";

  const req = $derived(syncView.current);
  const file = $derived(req ? (encoder.files.find((f) => f.path === req.path) ?? null) : null);

  $effect(() => { if (req && !file) syncView.close(); });

  // L'inspecteur (resté visible) suit le fichier calé, sans toucher à la sélection de la liste.
  $effect(() => { if (req && file) untrack(() => inspector.setFocusedPath(req.path)); });

  // Un espace de travail ouvert masque l'Accueil (calage compris, resté monté) : on coupe la lecture.
  const spaceOpen = $derived(!!spaceOf(windows.current?.id));
  $effect(() => {
    if (!spaceOpen) return;
    for (const v of document.querySelectorAll<HTMLVideoElement>(".sync-host video")) v.pause();
  });

  const close = () => syncView.close();
</script>

{#if req && file}
  <div class="sync-host">
  {#key syncRequestKey(req)}
    {#if req.kind === "audio"}
      <AudioSyncView {file} streamIndex={req.streamIndex} onclose={close} />
    {:else if req.kind === "subtitle"}
      <SubtitleDelayView {file} streamIndex={req.streamIndex} onclose={close} />
    {:else if req.kind === "external"}
      <SubtitleDelayView {file} externalPath={req.externalPath} onclose={close} />
    {:else if req.kind === "player"}
      <PlayerView {file} onclose={close} />
    {:else}
      <SubtitleSyncView {file} result={req.result} srtPath={req.srtPath} onclose={close} />
    {/if}
  {/key}
  </div>
{/if}

<style>
  .sync-host { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; }
</style>
