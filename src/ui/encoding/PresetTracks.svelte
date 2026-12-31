<script lang="ts">
  import { langCodesText } from "#lib/stores/encoding/allLangs";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { plural } from "#lib/utils";
  import { Note, SettingGroup, SettingRow, Switch } from "#components/base";

  import PresetLangTable    from "./PresetLangTable.svelte";

  let {
    includeLangs = false,
    oninclude,
  }: {
    /** Mémoriser langues conservées + piste audio / sous-titres par défaut avec le préréglage. */
    includeLangs?: boolean;
    /** « Mémoriser » actionné à la main. */
    oninclude?: (on: boolean) => void;
  } = $props();

  let langsSummary = $derived(
    `Audio : ${langCodesText(encoder.defaultAudioLangs, "—")} · Sous-titres : ${langCodesText(encoder.defaultSubLangs, "—", "tous")} · Sous-titres par défaut : ${
      encoder.defaultSubLang === "" ? "inchangé" : encoder.defaultSubLang === "__none__" ? "aucun" : encoder.defaultSubLang
    } · Audio par défaut : ${
      encoder.defaultAudioRules.enabled ? plural(encoder.defaultAudioRules.rules.filter((r) => r.enabled).length, "règle") : "inchangé"
    } · Selon le type : ${
      encoder.autoTracksEnabled ? plural(encoder.autoTrackRules.filter((r) => r.enabled).length, "règle") : "coupé"
    }`,
  );
</script>

<!-- Pistes du préréglage (ex-onglet Encodage › Pistes) : langues conservées. L'audio et les sous-titres par défaut sont
     dans l'onglet « Pistes par défaut » (PresetDefaultAudioTable, PresetDefaultSubTable, rendus par PresetsTab).
     Ces réglages sont globaux ; « Mémoriser avec ce préréglage » les embarque dans le préréglage
     (EncodePreset.defaultAudioLangs / defaultSubLangs / defaultSubLang / defaultAudioRules / trackRules).
     Les langues conservées et leurs exceptions par type de contenu forment un seul tableau (PresetLangTable) ; les
     exceptions suivent le même interrupteur : mémorisées, elles s'appliquent aux fichiers qui utilisent ce préréglage. -->
<SettingGroup
  title="Pistes"
  description="Langues cochées à l'ouverture d'un fichier, piste audio et piste de sous-titres lues d'office dans le fichier encodé."
>
  <SettingRow
    title="Mémoriser avec ce préréglage"
    description={includeLangs
      ? "Appliqué à chaque activation du préréglage : langues conservées, règles par type de contenu, audio et sous-titres par défaut."
      : "Le préréglage n'y touche pas : ces réglages restent communs à tous les préréglages."}
  >
    <Switch checked={includeLangs} label="Mémoriser les pistes avec le préréglage" onchange={(v) => oninclude?.(v)} />
  </SettingRow>
</SettingGroup>
{#if includeLangs}
  <Note>{langsSummary}</Note>
{/if}

<PresetLangTable memorized={includeLangs} />

