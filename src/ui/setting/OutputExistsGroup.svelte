<!-- OutputExistsGroup.svelte — Encodage › Sortie : que faire si le fichier de sortie existe déjà. Politique globale, pas par
     préréglage : un préréglage « Écraser » appliqué par erreur détruirait des fichiers. -->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { OutputExistsPolicy } from "#lib/stores/types";
  import ServiceChoices from "./service/ServiceChoices.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";

  const EXISTS_OPTIONS: { id: OutputExistsPolicy; label: string; desc: string }[] = [
    { id: "skip", label: "Ignorer", desc: "Rien n'est écrasé. « Réessayer » relance le fichier une fois la sortie supprimée." },
    { id: "number", label: "Numéroter", desc: "Écrit « nom (1).mkv » à côté de l'existant. Les doublons d'une même file aussi." },
    { id: "overwrite", label: "Écraser", desc: "L'existant part à la Corbeille, sinon la sortie est numérotée (disque réseau…)." },
  ];
</script>

<ServicePanel title="Si la sortie existe déjà" note="Pour tous les encodages, quel que soit le préréglage">
  <ServiceChoices label="Si la sortie existe déjà" options={EXISTS_OPTIONS} value={encoder.onOutputExists} onchange={(id) => encoder.setOnOutputExists(id)} />
  <p class="foot">Une vidéo d'origine de la file n'est jamais remplacée.</p>
</ServicePanel>

<style>
  .foot { margin: auto 0 0; padding-top: var(--sp-5); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
</style>
