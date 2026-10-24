<!-- MotionOption.svelte — une ligne de réglage de Paramètres › Apparence › Animations (SettingRow + Segmented) :
     libellé, choix segmentés, aide et mention « limité par le niveau ».
     Générique : `value` et `onpick` portent le type de l'option (« fade », « slide »…). -->
<script lang="ts" generics="T extends string | boolean">
  import type { Snippet } from "svelte";
  import { SettingRow, Segmented } from "#components/base";

  type Opt = { id: T; label: string; hint?: string };

  let {
    label,
    options,
    value,
    onpick,
    hint,
    limited = false,
    limitedNote = "",
    extra,
  }: {
    label: string;
    options: readonly Opt[];
    value: T;
    onpick: (v: T) => void;
    /** Aide sous le libellé. */
    hint?: string;
    /** Le niveau global (Réduit / Aucun) neutralise ce réglage : choix atténués + mention. */
    limited?: boolean;
    limitedNote?: string;
    /** Contenu libre sous la ligne (aperçu, bouton « Tester »…). */
    extra?: Snippet;
  } = $props();

  const note = $derived(limited && limitedNote ? limitedNote : hint);
</script>

<SettingRow title={label} description={note} descriptionTone={limited && limitedNote ? "warn" : "default"} below={extra}>
  <div class:dim={limited}>
    <Segmented {label} {options} {value} onchange={onpick} />
  </div>
</SettingRow>

<style>
  .dim { opacity: 0.55; }
</style>
