<!-- SettingsAppearanceWindow.svelte — Paramètres › Apparence : UNE section, sans coquille de navigation.
     Porte la « remise à zéro totale » (confirmation en deux clics) qui vivait dans l'ancienne page Paramètres. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import WindowSearch from "./WindowSearch.svelte";
  import AppearanceTab from "$components/setting/AppearanceTab.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { resetEverything } from "$lib/stores/prefs/resetApp";
  import { settingsConfig as cfg } from "$lib/stores/app/settingsConfig.svelte";

  let confirmReset = $state(false);
  /** Remise à zéro totale (confirmation en deux clics) : efface tout puis redémarre l'application. */
  let resetting = $state(false);

  async function handleReset() {
    if (resetting) return;
    if (!confirmReset) {
      confirmReset = true;
      setTimeout(() => (confirmReset = false), 5000);
      return;
    }
    confirmReset = false;
    resetting = true;
    try {
      await resetEverything(); // redémarre l'application en cas de succès
    } catch (e) {
      resetting = false;
      encoder.log(`Erreur remise à zéro complète : ${e}`, "error");
    }
  }
</script>

<WindowBody>
  {#snippet header()}<WindowSearch windowId="settings-appearance" />{/snippet}
  <AppearanceTab {confirmReset} {resetting} onReset={handleReset} onResetPartDone={cfg.load} />
</WindowBody>
