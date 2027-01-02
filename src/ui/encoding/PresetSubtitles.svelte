<!--
  PresetSubtitles — onglet « Sous-titres » de la fiche d'un préréglage (réglages communs à tous les préréglages).
    part="main"   : ce que deviennent les sous-titres dans la vidéo, et l'extraction à part ;
    part="codecs" : tableau des règles par codec d'origine ;
    part="style"  : style appliqué aux SRT convertis.
-->
<script lang="ts">
  import { OUTPUT_HELP } from "#lib/ui/settingsHelp";
  import { Badge, Button, Field, Segmented, SettingGroup, SettingRow, Switch, Select } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { SubExtractFormat, SubExtractNaming, SubExtractPathMode, SubtitleTargetCodec } from "#lib/stores/types";
  import { ChevronDown } from "@lucide/svelte";
  import { STYLE_PRESETS } from "#lib/subtitles/assModel";
  import { fromAssPatch, presetStyle, toAssStyle } from "#lib/subtitles/subtitleStyle";
  import StyleFields from "../sync/StyleFields.svelte";
  import StylePreview from "../sync/StylePreview.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import PresetCols from "./PresetCols.svelte";
  import { SCOPE_ALL } from "./presetScope";

  let { part = "main", ondetail }: { part?: "main" | "codecs" | "style"; ondetail?: (id: "subcodecs" | "substyle") => void } = $props();

  let subtitleCodecRules = $derived(encoder.subtitleCodecRules);
  let container          = $derived(encoder.container);

  type Src = { id: string; label: string };

  const KNOWN_SUB_CODECS: Src[] = [
    { id: "subrip",            label: "SRT"      },
    { id: "ass",               label: "ASS"      },
    { id: "ssa",               label: "SSA"      },
    { id: "webvtt",            label: "WebVTT"   },
    { id: "mov_text",          label: "MOV_TEXT" },
    { id: "hdmv_pgs_subtitle", label: "PGS"      },
    { id: "dvd_subtitle",      label: "DVD Sub"  },
  ];
  const DEFAULT_SRC: Src = { id: "__default__", label: "Autres codecs" };

  const TARGET_CODECS: { id: SubtitleTargetCodec; label: string; mkvOnly: boolean; mp4Only: boolean }[] = [
    { id: "srt",      label: "SRT",      mkvOnly: false, mp4Only: false },
    { id: "ass",      label: "ASS",      mkvOnly: true,  mp4Only: false },
    { id: "mov_text", label: "MOV_TEXT", mkvOnly: false, mp4Only: true  },
  ];

  // Codecs image : impossibles à convertir en texte, donc toujours copiés.
  const IMAGE_BASED = new Set(["hdmv_pgs_subtitle", "dvd_subtitle"]);

  /* ── Codecs présents dans la liste de fichiers ──────────────────────────── */

  let presentSrcCodecs = $derived(
    new Set(
      encoder.files
        .flatMap((f: { streams: { codec_type: string; codec_name: string }[] }) => f.streams)
        .filter((s: { codec_type: string }) => s.codec_type === "subtitle")
        .map((s: { codec_name: string }) => s.codec_name.toLowerCase()),
    ),
  );
  let presentList = $derived(KNOWN_SUB_CODECS.filter((c) => presentSrcCodecs.has(c.id)));
  let otherList   = $derived([...KNOWN_SUB_CODECS.filter((c) => !presentSrcCodecs.has(c.id)), DEFAULT_SRC]);

  let othersOpen = $state(false);
  let showOthers = $derived(othersOpen || presentList.length === 0);

  /* ── Règles ─────────────────────────────────────────────────────────────── */

  function getRule(srcId: string) {
    return (
      subtitleCodecRules[srcId] ??
      subtitleCodecRules["__default__"] ??
      { action: "copy" as const, targetCodec: "srt" as SubtitleTargetCodec }
    );
  }
  const setAction = (srcId: string, action: "copy" | "convert") =>
    encoder.setSubtitleCodecRule(srcId, { ...getRule(srcId), action });
  const setTarget = (srcId: string, targetCodec: SubtitleTargetCodec) =>
    encoder.setSubtitleCodecRule(srcId, { ...getRule(srcId), action: "convert", targetCodec });

  /** Formats cibles proposés : ASS n'existe qu'en MKV, MOV_TEXT qu'en MP4. */
  let targetOptions = $derived(
    TARGET_CODECS.filter((t) => !((t.mkvOnly && container === "mp4") || (t.mp4Only && container === "mkv"))).map((t) => ({ id: t.id, label: t.label })),
  );
  const ACTIONS = [
    { id: "copy", label: "Copier" },
    { id: "convert", label: "Convertir" },
  ] as const;

  // Résumé : codecs présents, sinon tous. Les codecs image comptent comme copiés.
  let summarySrcs = $derived(presentList.length > 0 ? presentList : [...KNOWN_SUB_CODECS, DEFAULT_SRC]);
  let convertCount = $derived(summarySrcs.filter((s) => !IMAGE_BASED.has(s.id) && getRule(s.id).action === "convert").length);
  let copyCount    = $derived(summarySrcs.length - convertCount);

  /* ── Style à l'encodage ─────────────────────────────────────────────────── */

  let subStyle = $derived(encoder.subtitleStyle);
  let assStyle = $derived(toAssStyle(subStyle));
  function applyStylePreset(id: string) {
    const p = presetStyle(id);
    if (p) encoder.setSubtitleStyle(p);
  }

  /* ── Extraction ─────────────────────────────────────────────────────────── */

  const FORMATS: { id: SubExtractFormat; label: string }[] = [
    { id: "srt", label: "SRT" },
    { id: "ass", label: "ASS" },
  ];
  const NAMINGS: { id: SubExtractNaming; label: string }[] = [
    { id: "source",  label: "Source" },
    { id: "cleaned", label: "Nettoyé" },
  ];
  const DESTS: { id: SubExtractPathMode; label: string }[] = [
    { id: "source",    label: "Dossier source"  },
    { id: "downloads", label: "Téléchargements" },
    { id: "custom",    label: "Personnalisé…"   },
  ];

  async function browse() {
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const selected = await dialog.open({ directory: true });
      if (selected && typeof selected === "string") encoder.setSubExtractCustomPath(selected);
    } catch (e) {
      console.error("Plugin dialog non disponible", e);
    }
  }
</script>

{#snippet ruleRow(src: Src, present: boolean)}
  {@const rule = getRule(src.id)}
  {@const isImage = IMAGE_BASED.has(src.id)}
  {@const isCopy = isImage || rule.action === "copy"}
  <SettingRow
    title={src.label}
    description={isImage ? "Codec image : conversion en texte impossible" : present ? "Présent dans vos fichiers" : undefined}
  >
    <div class="ctl" role="group" aria-label="Règle pour {src.label}">
      {#if isImage}
        <Badge tone="muted">Copie forcée</Badge>
      {:else}
        <Segmented
          options={ACTIONS}
          value={rule.action}
          onchange={(a) => setAction(src.id, a)}
          label="Action pour {src.label}"
        />
        {#if isCopy}
          <span class="muted">Piste conservée telle quelle</span>
        {:else}
          <Select size="sm" class="w-40"
            options={fromSegments(targetOptions)}
            value={rule.targetCodec}
            onchange={(t) => setTarget(src.id, t)}
            aria-label="Format cible pour {src.label}"
          />
        {/if}
      {/if}
    </div>
  </SettingRow>
{/snippet}

{#if part === "main"}
  <PresetCols leftTitle="Dans la vidéo encodée" rightTitle="Extraits à part">
    {#snippet left()}
      <ServiceRow label="Règles par codec" detail="{copyCount} conservé{copyCount > 1 ? 's' : ''}, {convertCount} converti{convertCount > 1 ? 's' : ''}" scope={SCOPE_ALL}>
        <Button variant="secondary" aria-label="Régler les règles par codec" onclick={() => ondetail?.("subcodecs")}>Régler…</Button>
      </ServiceRow>
      <ServiceRow label="Style des SRT" scope={SCOPE_ALL} tone={container === "mp4" && subStyle.enabled ? "warn" : undefined}
        detail={container === "mp4" ? "Sans effet en MP4" : "Convertis en ASS avec ce style"}>
        {#if subStyle.enabled}<Button variant="secondary" aria-label="Régler le style des SRT" onclick={() => ondetail?.("substyle")}>Régler…</Button>{/if}
        <Switch checked={subStyle.enabled} onchange={(v: boolean) => encoder.setSubtitleStyle({ enabled: v })} label="Appliquer un style aux sous-titres SRT" />
      </ServiceRow>
    {/snippet}
    {#snippet right()}
      <ServiceRow label="Format des sous-titres extraits" help={OUTPUT_HELP.subFormat} scope={SCOPE_ALL}>
        <Segmented options={FORMATS} value={encoder.subExtractFormat} onchange={(v) => encoder.setSubExtractFormat(v)} label="Format des sous-titres extraits" />
      </ServiceRow>
      <ServiceRow label="Nommage des sous-titres" help={OUTPUT_HELP.subNaming} scope={SCOPE_ALL}>
        <Segmented options={NAMINGS} value={encoder.subExtractNaming} onchange={(v) => encoder.setSubExtractNaming(v)} label="Nommage des sous-titres" />
      </ServiceRow>
      <ServiceRow label="Dossier des sous-titres extraits" scope={SCOPE_ALL}>
        <Select class="w-48" options={fromSegments(DESTS)} value={encoder.subExtractPathMode} onchange={(v) => encoder.setSubExtractPathMode(v)} aria-label="Dossier des sous-titres extraits" />
      </ServiceRow>
      {#if encoder.subExtractPathMode === "custom"}
        <ServiceRow label="Chemin du dossier" stacked tone="warn" detail={encoder.subExtractCustomPath ? undefined : "Indiquez un dossier, sinon l'extraction n'a pas de destination"}>
          <div class="path">
            <Field mono class="flex-1 min-w-0" value={encoder.subExtractCustomPath} placeholder="Chemin complet du dossier…" aria-label="Chemin du dossier de destination"
              oninput={(e) => encoder.setSubExtractCustomPath((e.target as HTMLInputElement).value)} />
            <Button variant="secondary" onclick={browse}>Parcourir</Button>
          </div>
        </ServiceRow>
      {/if}
    {/snippet}
  </PresetCols>
{:else if part === "codecs"}
  <!-- ── Règles par codec ──────────────────────────────────────────────────── -->
  <SettingGroup
    title="Règles par codec source"
    description="Pour chaque codec source : conserver la piste telle quelle, ou la convertir. {copyCount} conservé{copyCount > 1 ? 's' : ''} · {convertCount} converti{convertCount > 1 ? 's' : ''}. Réglage global, commun à tous les préréglages."
  >
    {#each presentList as src (src.id)}{@render ruleRow(src, true)}{/each}

    {#if presentList.length > 0}
      <SettingRow title="Autres codecs ({otherList.length})" description="Codecs absents de vos fichiers.">
        <Button variant="secondary" size="sm" aria-expanded={showOthers} onclick={() => (othersOpen = !othersOpen)}>
          <ChevronDown class={showOthers ? "ico-sm" : "ico-sm chev--closed"} />
          {showOthers ? "Masquer" : "Afficher"}
        </Button>
      </SettingRow>
    {/if}

    {#if showOthers}
      {#each otherList as src (src.id)}{@render ruleRow(src, false)}{/each}
    {/if}
  </SettingGroup>

{:else}
  <!-- ── Style à l'encodage ────────────────────────────────────────────────── -->
  <SettingGroup
    title="Style des sous-titres"
    description="Les pistes SRT incluses (internes copiées et externes) sont converties en ASS avec ce style à l'encodage. Réglage global, commun à tous les préréglages."
  >
    <SettingRow
      title="Appliquer un style aux sous-titres SRT"
      description={container === "mp4" ? "Sans effet en MP4 : les sous-titres y sont en mov_text, sans style." : "Les pistes ASS gardent leurs propres styles."}
      descriptionTone={container === "mp4" && subStyle.enabled ? "warn" : "default"}
    >
      <Switch checked={subStyle.enabled} onchange={(v: boolean) => encoder.setSubtitleStyle({ enabled: v })} label="Appliquer un style aux sous-titres SRT" />
    </SettingRow>
    {#if subStyle.enabled}
      <SettingRow title="Préréglage">
        <div class="ctl" role="group" aria-label="Préréglages de style">
          {#each STYLE_PRESETS as p (p.id)}
            <Button size="sm" variant="secondary" onclick={() => applyStylePreset(p.id)}>{p.label}</Button>
          {/each}
        </div>
      </SettingRow>
      <SettingRow title="Réglages" description="Tailles en pixels d'une image 1080p, ramenées à la définition de la vidéo par le lecteur. Préférez une police courante : une police absente du lecteur est remplacée." stacked>
        {#snippet below()}
          <div class="style-edit">
            <StyleFields style={assStyle} onchange={(patch) => encoder.setSubtitleStyle(fromAssPatch(patch))} />
            <StylePreview style={assStyle} />
          </div>
        {/snippet}
      </SettingRow>
    {/if}
  </SettingGroup>

{/if}

<style>
  .ctl { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: var(--sp-4) var(--sp-5); }
  .muted { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .path { display: flex; align-items: center; gap: var(--sp-3); }
  .style-edit { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--sp-5); align-items: start; }
  @media (max-width: 1000px) { .style-edit { grid-template-columns: minmax(0, 1fr); } }
  :global(.chev--closed) { transform: rotate(-90deg); }
</style>
