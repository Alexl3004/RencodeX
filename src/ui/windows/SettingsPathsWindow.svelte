<!-- SettingsPathsWindow.svelte — Encodage › Sortie : UNE section, sans coquille de navigation.
     Deux colonnes : dossiers de sortie (PathsTab) et « Si le fichier existe » (OutputExistsGroup). -->
<script lang="ts">
  import { onMount } from "svelte";
  import WindowBody from "./WindowBody.svelte";
  import { SettingGrid, SettingPage, SettingStats } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import PathsTab from "#components/setting/PathsTab.svelte";
  import OutputExistsGroup from "#components/setting/OutputExistsGroup.svelte";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";

  onMount(() => cfg.load());

  // Direction B : chiffres clés en tête de page.
  const EXISTS: Record<string, string> = { skip: "Ignorer", number: "Numéroter", overwrite: "Écraser" };
  const folderName = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
  const stats = $derived.by((): StatItem[] => {
    const n = new Set(cfg.form.output_dir_presets).size;
    const def = cfg.form.default_output_dir;
    const ex = encoder.onOutputExists;
    return [
      { label: "Dossiers prédéfinis", value: String(n), detail: "Inspecteur, revue, menu Encodage", tone: n ? "ok" : "off" },
      { label: "Dossier par défaut", value: def ? folderName(def) : "Aucun", detail: def || "Repli sur Téléchargements", tone: def ? "ok" : "off", mono: !!def },
      { label: "Si la sortie existe", value: EXISTS[ex] ?? ex, detail: "Tous les encodages", tone: ex === "overwrite" ? "warn" : "ok" },
    ];
  });
</script>

<!-- Page à navigation : chemins enregistrés (ajout compris) et « Si la sortie existe déjà ». -->
<WindowBody fit>
  <SettingPage title="Sortie" nav heading description="Où vont les fichiers encodés, et que faire si le fichier existe déjà.">
    <SettingStats items={stats} label="Sortie" />
    <SettingGrid>
      <PathsTab
        boxed
        presets={cfg.form.output_dir_presets}
        defaultPath={cfg.form.default_output_dir}
        onAdd={cfg.addPreset}
        onRemove={cfg.removePreset}
        onSetDefault={cfg.setDefaultOutputPreset}
      />
      <OutputExistsGroup boxed />
    </SettingGrid>
  </SettingPage>
</WindowBody>
