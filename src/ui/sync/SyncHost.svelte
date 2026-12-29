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
  import { fullscreen } from "#lib/stores/app/fullscreen.svelte";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import { syncRequestKey, syncView } from "#lib/stores/app/syncView.svelte";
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

  // Plein écran : seulement pour le lecteur agrandi à l'écran ; gardé d'un fichier à l'autre, quitté dans tous les autres cas.
  const playerUp = $derived(req?.kind === "player" && !!file && !spaceOpen && !startRecapUi.current);
  $effect(() => { if (!playerUp) void fullscreen.set(false); });
  $effect(() => {
    const unwatch = fullscreen.watch();
    return () => { unwatch(); void fullscreen.set(false); };
  });

  const close = () => syncView.close();
</script>

{#if req && file}
  <div class="sync-host">
  {#if req.kind === "player"}
    {#key syncRequestKey(req)}<PlayerView {file} sample={essai} onclose={close} />{/key}
  {:else}
    <!-- Studio : un cadre par fichier ; il monte lui-même tous ses outils (pas d'onglets). -->
    {#key file.path}<StudioFrame {file} onclose={close} />{/key}
  {/if}
  </div>
{/if}

<style>
  .sync-host { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; }
</style>
