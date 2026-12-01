<!--
  SyncHost — affiche le Studio (StudioFrame : un lecteur et une frise partagés ; l'outil — calage audio, calage des
  sous-titres, chapitres, coupes, ajout — change avec la demande) ou le lecteur agrandi demandé (`syncView`)
  dans la zone centrale, à la place des vues et de la liste (restées montées et masquées : sélection et défilement
  conservés). Pendant le Studio, l'inspecteur est masqué (voir +page) ; il reste visible avec le lecteur agrandi.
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
  import StudioAddView from "./StudioAddView.svelte";
  import StudioCutView from "./StudioCutView.svelte";
  import StudioChaptersView from "./StudioChaptersView.svelte";
  import PlayerView from "#components/player/PlayerView.svelte";
  import StudioFrame from "./StudioFrame.svelte";

  const req = $derived(syncView.current);
  const file = $derived(req ? (encoder.files.find((f) => f.path === req.path) ?? null) : null);
  // Lecteur de l'essai d'encodage. Lu ici (et non `req.sample` dans le gabarit) : à la fermeture, `req` passe à null
  // avant le démontage du lecteur, qui relit encore ses props.
  const essai = $derived(req?.kind === "player" && !!req.sample);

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
  {#if req.kind === "player"}
    {#key syncRequestKey(req)}<PlayerView {file} sample={essai} onclose={close} />{/key}
  {:else}
    <!-- Studio : un cadre par fichier (lecteur et frise gardés d'un outil à l'autre), l'outil change avec la demande. -->
    {#key file.path}
      <StudioFrame {file} onclose={close}>
        {#key syncRequestKey(req)}
          {#if req.kind === "audio"}
            <AudioSyncView {file} streamIndex={req.streamIndex} onclose={close} />
          {:else if req.kind === "subtitle"}
            <SubtitleDelayView {file} streamIndex={req.streamIndex} onclose={close} />
          {:else if req.kind === "external"}
            <SubtitleDelayView {file} externalPath={req.externalPath} onclose={close} />
          {:else if req.kind === "add"}
            <StudioAddView {file} onclose={close} />
          {:else if req.kind === "cut"}
            <StudioCutView {file} onclose={close} />
          {:else if req.kind === "chapters"}
            <StudioChaptersView {file} onclose={close} />
          {:else if req.kind === "download"}
            <SubtitleSyncView {file} result={req.result} srtPath={req.srtPath} onclose={close} />
          {/if}
        {/key}
      </StudioFrame>
    {/key}
  {/if}
  </div>
{/if}

<style>
  .sync-host { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; }
</style>
