<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { OutputExistsPolicy } from "#lib/stores/types";
  import { Note, SettingGroup, SettingRow, Select } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";

  type Opt = { id: OutputExistsPolicy; label: string; desc: string };

  const EXISTS_OPTIONS: Opt[] = [
    {
      id: "skip",
      label: "Ignorer",
      desc: "Le fichier est marqué « Ignoré » et rien n'est écrasé. « Réessayer » le relance une fois la sortie supprimée.",
    },
    {
      id: "number",
      label: "Numéroter",
      desc: "Écrit « nom (1).mkv », « nom (2).mkv »… à côté de l'existant, qui n'est jamais touché.",
    },
    {
      id: "overwrite",
      label: "Écraser",
      desc: "Remplace le fichier existant, qui part à la Corbeille. S'il ne peut pas y aller (disque réseau…), la sortie est numérotée.",
    },
  ];

  /** Direction B : groupe posé dans une seule carte. */
  let { boxed = false }: { boxed?: boolean } = $props();
  let onExists = $derived(encoder.onOutputExists);
  let current = $derived(EXISTS_OPTIONS.find((o) => o.id === onExists));
  let note = $derived(
    onExists === "overwrite"
      ? { text: "Une vidéo d'origine de la file n'est jamais remplacée : la sortie est alors numérotée. Deux fichiers de la file visant le même nom restent refusés.", warn: true }
      : onExists === "number"
        ? { text: "Les doublons entre fichiers de la même file sont aussi numérotés.", warn: false }
        : null,
  );
</script>

<!-- Politique globale (pas par préréglage : un préréglage « Écraser » appliqué par erreur détruirait des fichiers). -->
<SettingGroup {boxed} title="Si la sortie existe déjà" description="S'applique à tous les encodages, quel que soit le préréglage.">
  <SettingRow title="Fichier du même nom" description="Comportement quand le dossier de sortie contient déjà le fichier.">
    <Select size="sm" class="w-48" options={fromSegments(EXISTS_OPTIONS)} value={onExists} onchange={(id) => encoder.setOnOutputExists(id as OutputExistsPolicy)} aria-label="Fichier du même nom" />
    {#snippet below()}
      {#if current}<p class="current" aria-live="polite">{current.desc}</p>{/if}
      {#if note}<Note tone={note.warn ? "warn" : "info"}>{note.text}</Note>{/if}
    {/snippet}
  </SettingRow>
</SettingGroup>

<style>
  .current { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
</style>
