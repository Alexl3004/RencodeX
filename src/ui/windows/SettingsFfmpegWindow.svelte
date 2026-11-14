<!-- SettingsFfmpegWindow.svelte — Paramètres › FFmpeg : UNE section, sans coquille de navigation.
     Pas de bouton « Sauvegarder » : un chemin valide s'applique tout de suite (comme les autres pages). -->
<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import WindowBody from "./WindowBody.svelte";
  import FfmpegTab from "#components/setting/FfmpegTab.svelte";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";

  onMount(() => cfg.load());
  onDestroy(() => cfg.cancelPendingChecks());

  // Vérification en direct du binaire (relancée à chaque changement du chemin, comme avant).
  $effect(() => {
    cfg.runFfmpegCheck(cfg.form.ffmpeg_path);
  });

  // Application directe : dès que la vérification confirme un binaire utilisable (ou que le champ est vidé = détection auto),
  // le chemin est enregistré. Un chemin invalide n'est jamais écrit.
  $effect(() => {
    const path = cfg.form.ffmpeg_path;
    if (cfg.ffmpegChecking || cfg.saving || path === cfg.savedFfmpegPath) return;
    const check = cfg.ffmpegCheck;
    const usable = path.trim() === "" || (!!check && check.path === path && check.exists && check.executable);
    if (usable) void cfg.save();
  });
</script>

<WindowBody dense fit>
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
</WindowBody>
