<!-- SettingsFfmpegWindow.svelte — Paramètres › FFmpeg : UNE section, sans coquille de navigation.
     Le bouton « Sauvegarder » (ex-pied de la barre latérale) est dans le pied de la fenêtre. -->
<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import WindowBody from "./WindowBody.svelte";
  import WindowSearch from "./WindowSearch.svelte";
  import SaveBar from "./SaveBar.svelte";
  import FfmpegTab from "$components/setting/FfmpegTab.svelte";
  import { settingsConfig as cfg } from "$lib/stores/app/settingsConfig.svelte";

  onMount(() => cfg.load());
  onDestroy(() => cfg.cancelPendingChecks());

  // Vérification en direct du binaire (relancée à chaque changement du chemin, comme avant).
  $effect(() => {
    cfg.runFfmpegCheck(cfg.form.ffmpeg_path);
  });
</script>

<WindowBody>
  {#snippet header()}<WindowSearch windowId="settings-ffmpeg" />{/snippet}
  <FfmpegTab
    bind:ffmpegPath={cfg.form.ffmpeg_path}
    envOverride={cfg.envSource.ffmpeg}
    ffmpegCheck={cfg.ffmpegCheck}
    ffmpegChecking={cfg.ffmpegChecking}
    onInput={(path) => cfg.scheduleFfmpegCheck(path)}
    onBrowse={(path) => {
      cfg.form.ffmpeg_path = path;
      cfg.runFfmpegCheck(path);
    }}
  />
  {#snippet footer()}<SaveBar />{/snippet}
</WindowBody>
