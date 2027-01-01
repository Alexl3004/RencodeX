<!-- OutputExistsGroup.svelte — Encodage › Sortie : que faire si le fichier de sortie existe déjà. Politique globale, pas par
     préréglage : un préréglage « Écraser » appliqué par erreur détruirait des fichiers. -->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { OutputExistsPolicy } from "#lib/stores/types";
  import ServicePanel from "./service/ServicePanel.svelte";

  const uid = $props.id();
  const EXISTS_OPTIONS: { id: OutputExistsPolicy; label: string; desc: string }[] = [
    { id: "skip", label: "Ignorer", desc: "Le fichier est marqué « Ignoré » et rien n'est écrasé. « Réessayer » le relance une fois la sortie supprimée." },
    { id: "number", label: "Numéroter", desc: "Écrit « nom (1).mkv », « nom (2).mkv »… à côté de l'existant, qui n'est jamais touché. Les doublons d'une même file sont aussi numérotés." },
    { id: "overwrite", label: "Écraser", desc: "L'existant part à la Corbeille. S'il ne peut pas y aller (disque réseau…), la sortie est numérotée. Une vidéo d'origine de la file n'est jamais remplacée, et deux fichiers visant le même nom restent refusés." },
  ];
</script>

<ServicePanel title="Si la sortie existe déjà" note="Pour tous les encodages, quel que soit le préréglage">
  <div class="opts" role="radiogroup" aria-label="Si la sortie existe déjà">
    {#each EXISTS_OPTIONS as o (o.id)}
      <label>
        <input type="radio" name="{uid}-exists" checked={encoder.onOutputExists === o.id} onchange={() => encoder.setOnOutputExists(o.id)} />
        <span>{o.label}<small>{o.desc}</small></span>
      </label>
    {/each}
  </div>
</ServicePanel>

<style>
  .opts { display: flex; flex-direction: column; margin-top: var(--sp-5); }
  label { display: flex; gap: var(--sp-5); padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  input { flex: none; width: 16px; height: 16px; margin: var(--sp-1) 0 0; accent-color: var(--color-accent-fill); }
  small { display: block; margin-top: var(--sp-1); font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
