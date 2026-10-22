<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { Note, SettingGroup, SettingRow, Switch } from "$components/base";

  import PresetLanguages    from "./PresetLanguages.svelte";
  import PresetDefaultAudio from "./PresetDefaultAudio.svelte";
  import PresetDefaultSubs  from "./PresetDefaultSubs.svelte";

  let {
    includeLangs = $bindable(false),
  }: {
    /** Mémoriser langues conservées + piste audio / sous-titres par défaut avec le préréglage. */
    includeLangs?: boolean;
  } = $props();

  let langsSummary = $derived(
    `Audio : ${encoder.defaultAudioLangs.join(", ") || "—"} · Sous-titres : ${encoder.defaultSubLangs.join(", ") || "—"} · Sous-titres par défaut : ${
      encoder.defaultSubLang === "" ? "inchangé" : encoder.defaultSubLang === "__none__" ? "aucun" : encoder.defaultSubLang
    } · Audio par défaut : ${
      encoder.defaultAudioRules.enabled ? `${encoder.defaultAudioRules.rules.filter((r) => r.enabled).length} règle(s)` : "inchangé"
    }`,
  );
</script>

<!-- Pistes du préréglage (ex-onglet Encodage › Pistes) : langues conservées, audio et sous-titres par défaut.
     Ces réglages sont globaux ; « Mémoriser avec ce préréglage » les embarque dans le préréglage
     (EncodePreset.defaultAudioLangs / defaultSubLangs / defaultSubLang / defaultAudioRules). -->
<SettingGroup
  title="Pistes"
  description="Langues cochées à l'ouverture d'un fichier, piste audio et piste de sous-titres lues d'office dans le fichier encodé."
>
  <SettingRow
    title="Mémoriser avec ce préréglage"
    description={includeLangs
      ? "Appliqué à chaque activation du préréglage : langues conservées, audio et sous-titres par défaut."
      : "Le préréglage n'y touche pas : ces réglages restent communs à tous les préréglages."}
  >
    <Switch checked={includeLangs} label="Mémoriser les pistes avec le préréglage" onchange={(v) => (includeLangs = v)} />
  </SettingRow>
</SettingGroup>
{#if includeLangs}
  <Note>{langsSummary}</Note>
{/if}

<PresetLanguages />
<PresetDefaultAudio />
<PresetDefaultSubs />
