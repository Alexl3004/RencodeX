<!--
  PresetTracks — onglet « Audio et pistes » de la fiche d'un préréglage : traitement de l'audio à gauche, langues et pistes par
  défaut à droite. « Régler… » ouvre le tableau de chaque réglage (PresetLangTable, PresetDefaultAudioTable, PresetDefaultSubTable).
  Ces trois réglages sont communs ; « Mémoriser avec ce préréglage » les embarque dans le préréglage.
-->
<script lang="ts">
  import { langCodesText } from "#lib/stores/encoding/allLangs";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import { PRESET_HELP } from "#lib/ui/presetHelp";
  import { plural } from "#lib/utils";
  import { langName } from "#lib/stores/naming";
  import type { AudioCodecRules } from "#lib/stores/types";
  import { Button, Select, Switch } from "#components/base";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import PresetCols from "./PresetCols.svelte";
  import { SCOPE_ALL, SCOPE_PRESET, scopeOf } from "./presetScope";

  let { includeLangs = false, oninclude, ondetail }: {
    /** Mémoriser langues conservées + piste audio / sous-titres par défaut avec le préréglage. */
    includeLangs?: boolean;
    /** « Mémoriser » actionné à la main. */
    oninclude?: (on: boolean) => void;
    /** « Régler… » : ouvre un tableau. */
    ondetail: (id: "langs" | "audiodef" | "subdef") => void;
  } = $props();

  const BITRATES = [128, 192, 256, 320].map((b) => ({ value: b, label: `${b} kb/s` }));
  const rulesMatch = (a: AudioCodecRules, b: AudioCodecRules) => {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => b[k] && a[k].action === b[k].action && a[k].targetCodec === b[k].targetCodec);
  };
  const audioPresets = $derived(encoder.allAudioPresets());
  const audioId = $derived(audioPresets.find((p) => rulesMatch(p.rules, encoder.audioCodecRules))?.id ?? null);
  const converts = $derived(Object.values(encoder.audioCodecRules).some((r) => r.action === "reencode"));

  const scope = $derived(scopeOf(includeLangs));
  const on = (rules: readonly { enabled: boolean }[]) => rules.filter((r) => r.enabled).length;
  const langs = $derived.by(() => {
    const n = encoder.autoTracksEnabled ? on(encoder.autoTrackRules) : 0;
    return `Audio ${langCodesText(encoder.defaultAudioLangs, "aucune")}, sous-titres ${langCodesText(encoder.defaultSubLangs, "aucun", "tous")}${n ? `, ${plural(n, "exception")}` : ""}`;
  });
  const audioDef = $derived(encoder.defaultAudioRules.enabled ? plural(on(encoder.defaultAudioRules.rules), "règle") : "Comme dans le fichier d'origine");
  const subDef = $derived.by(() => {
    const r = prefs.defaultSubRules;
    const n = r.enabled ? on(r.rules) : 0;
    const base = encoder.defaultSubLang === "" ? "Comme dans l'original" : encoder.defaultSubLang === "__none__" ? "Aucun" : langName(encoder.defaultSubLang);
    return n ? `${base}, ${plural(n, "exception")}` : base;
  });
</script>

<PresetCols leftTitle="Audio" rightTitle="Langues et pistes par défaut">
  {#snippet left()}
    <ServiceRow label="Traitement de l'audio" help={PRESET_HELP.audioProcessing} scope={SCOPE_PRESET}>
      <Select class="w-48" placeholder="Personnalisé" options={audioPresets.map((p) => ({ value: p.id, label: p.label }))} value={audioId ?? ""} onchange={(id) => id && encoder.applyAudioPreset(id)} aria-label="Traitement de l'audio" />
    </ServiceRow>
    <ServiceRow label="Débit des pistes converties" help={PRESET_HELP.audioBitrate} detail={converts ? undefined : "Sans effet, tout est copié"} scope={SCOPE_PRESET} disabled={!converts}>
      <Select class="w-48" options={BITRATES} value={encoder.audioBitrate} disabled={!converts} onchange={(b) => b !== null && encoder.setAudioBitrate(b)} aria-label="Débit des pistes converties" />
    </ServiceRow>
    <ServiceRow label="Règles par format" scope={SCOPE_ALL}>
      <Button variant="secondary" onclick={() => void windows.open({ id: "encoding-audio" })}>Ouvrir Règles audio</Button>
    </ServiceRow>
  {/snippet}
  {#snippet right()}
    <ServiceRow label="Langues gardées" detail={langs} {scope} wrap><Button variant="secondary" aria-label="Régler les langues gardées" onclick={() => ondetail("langs")}>Régler…</Button></ServiceRow>
    <ServiceRow label="Audio lu d'office" detail={audioDef} {scope} wrap><Button variant="secondary" aria-label="Régler l'audio lu d'office" onclick={() => ondetail("audiodef")}>Régler…</Button></ServiceRow>
    <ServiceRow label="Sous-titres affichés d'office" detail={subDef} {scope} wrap><Button variant="secondary" aria-label="Régler les sous-titres affichés d'office" onclick={() => ondetail("subdef")}>Régler…</Button></ServiceRow>
    <ServiceRow label="Mémoriser avec ce préréglage" detail={includeLangs ? "Il garde ses propres langues" : "Coupé : ces trois réglages sont communs"}>
      <Switch checked={includeLangs} label="Mémoriser les pistes avec ce préréglage" onchange={(v) => oninclude?.(v)} />
    </ServiceRow>
  {/snippet}
</PresetCols>
