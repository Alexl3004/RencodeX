<!-- OutputExistsGroup.svelte — Encodage › Sortie : que faire si le fichier de sortie existe déjà. Politique globale, pas par
     préréglage : un préréglage « Écraser » appliqué par erreur détruirait des fichiers. -->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { OutputExistsPolicy } from "#lib/stores/types";
  import ServiceChoices from "./service/ServiceChoices.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";

  const EXISTS_OPTIONS: { id: OutputExistsPolicy; label: string; desc: string }[] = [
    { id: "skip", label: "Ignorer", desc: "Le fichier est marqué « Ignoré » et rien n'est écrasé. « Réessayer » le relance une fois la sortie supprimée." },
    { id: "number", label: "Numéroter", desc: "Écrit « nom (1).mkv », « nom (2).mkv »… à côté de l'existant, qui n'est jamais touché. Les doublons d'une même file sont aussi numérotés." },
    { id: "overwrite", label: "Écraser", desc: "L'existant part à la Corbeille. S'il ne peut pas y aller (disque réseau…), la sortie est numérotée. Une vidéo d'origine de la file n'est jamais remplacée, et deux fichiers visant le même nom restent refusés." },
  ];
</script>

<ServicePanel title="Si la sortie existe déjà" note="Pour tous les encodages, quel que soit le préréglage">
  <ServiceChoices label="Si la sortie existe déjà" options={EXISTS_OPTIONS} value={encoder.onOutputExists} onchange={(id) => encoder.setOnOutputExists(id)} />
</ServicePanel>
