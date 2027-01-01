<!--
  PresetContainer — onglet « Fichier » de la fiche d'un préréglage : conteneur, icône et renommage à gauche, informations écrites
  dans le fichier à droite. « Mémoriser » coupé : la valeur est commune aux préréglages qui n'ont pas la leur.
  « Si la sortie existe déjà » est global : Encodage › Sortie (OutputExistsGroup).
-->
<script lang="ts">
  import { OUTPUT_HELP } from "#lib/ui/settingsHelp";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { AttachmentsMode, ChaptersMode, ContainerFormat, EncoderTagMode, MetadataMode, TitleMode, TrackTitleMode } from "#lib/stores/types";
  import {
    ATTACHMENTS_OPTIONS, CHAPTERS_OPTIONS, ENCODER_OPTIONS, METADATA_OPTIONS, TITLE_OPTIONS, TRACK_TITLE_OPTIONS,
  } from "#lib/stores/encoding/outputMetadata";
  import { PRESET_ICONS, presetTileIcon } from "#lib/stores/encoding/presetIcons";
  import { X } from "@lucide/svelte";
  import { Button, Flyout, Segmented, Select, Switch } from "#components/base";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import PresetCols from "./PresetCols.svelte";
  import { scopeOf } from "./presetScope";

  let { includeContainer = false, includeMetadata = false, includeNaming = $bindable(false), icon = $bindable(null), oninclude }: {
    /** Mémoriser le conteneur de sortie avec le préréglage. */
    includeContainer?: boolean;
    /** Mémoriser les métadonnées de sortie avec le préréglage. */
    includeMetadata?: boolean;
    /** Le préréglage applique ses propres modèles de nom. */
    includeNaming?: boolean;
    icon?: string | null;
    /** « Mémoriser » actionné à la main. */
    oninclude?: (group: "container" | "metadata", on: boolean) => void;
  } = $props();

  const CONTAINERS: readonly { id: ContainerFormat; label: string }[] = [{ id: "mkv", label: "MKV" }, { id: "mp4", label: "MP4" }];
  let iconOpen = $state(false);
  const Ico = $derived(presetTileIcon(icon ?? undefined, encoder.videoMode).component);
  function pickIcon(key: string | null) { icon = key; iconOpen = false; }
</script>

{#snippet choice(title: string, options: readonly { id: string; label: string; desc: string }[], value: string, select: (id: string) => void, warn = "")}
  <ServiceRow label={title} detail={warn || options.find((o) => o.id === value)?.desc} tone={warn ? "warn" : undefined}>
    <Select class="w-48" options={options.map((o) => ({ value: o.id, label: o.label }))} {value} onchange={(v) => v !== null && select(v)} aria-label={title} />
  </ServiceRow>
{/snippet}

<PresetCols leftTitle="Fichier" rightTitle="Informations écrites dedans">
  {#snippet left()}
    <ServiceRow label="Conteneur" help={OUTPUT_HELP.container} scope={scopeOf(includeContainer)} tone={encoder.container === "mp4" ? "warn" : undefined}
      detail={encoder.container === "mp4" ? "MP4 : les styles des sous-titres ASS sont perdus" : "MKV garde tout, MP4 est plus compatible"}>
      <Segmented options={CONTAINERS} value={encoder.container} onchange={(c) => encoder.setContainer(c)} label="Conteneur" />
    </ServiceRow>
    <ServiceRow label="Mémoriser le conteneur" detail={includeContainer ? "Ce préréglage garde le sien" : "Coupé : le choix commun s'applique"}>
      <Switch checked={includeContainer} label="Mémoriser le conteneur avec ce préréglage" onchange={(v) => oninclude?.("container", v)} />
    </ServiceRow>
    <ServiceRow label="Renommage en masse" detail="Applique ses propres modèles de nom">
      <Switch checked={includeNaming} label="Mémoriser le renommage en masse" onchange={(v) => (includeNaming = v)} />
    </ServiceRow>
    <ServiceRow label="Icône" detail="Dans la colonne « Préréglage » de la file">
      <Flyout label="Icône du préréglage" size="md" placement="bottom-end" bind:open={iconOpen}>
        {#snippet trigger()}<Ico class="ico" aria-hidden="true" />Changer…{/snippet}
        <div class="icon-grid" role="radiogroup" aria-label="Icône du préréglage">
          <Button variant="bare" class="icon-choice {icon === null ? 'icon-choice--on' : ''}" role="radio" aria-checked={icon === null} aria-label="Aucune icône" title="Aucune icône" onclick={() => pickIcon(null)}><X class="ico-sm" aria-hidden="true" /></Button>
          {#each PRESET_ICONS as ic (ic.key)}
            {@const Choice = ic.component}
            <Button variant="bare" class="icon-choice {icon === ic.key ? 'icon-choice--on' : ''}" role="radio" aria-checked={icon === ic.key} aria-label={ic.label} title={ic.label} onclick={() => pickIcon(ic.key)}><Choice class="ico-sm" aria-hidden="true" /></Button>
          {/each}
        </div>
      </Flyout>
    </ServiceRow>
  {/snippet}
  {#snippet right()}
    {@render choice("Titre du fichier", TITLE_OPTIONS, encoder.titleMode, (id) => encoder.setTitleMode(id as TitleMode))}
    {@render choice("Mention de l'encodeur", ENCODER_OPTIONS, encoder.encoderTag, (id) => encoder.setEncoderTag(id as EncoderTagMode))}
    {@render choice("Titres des pistes", TRACK_TITLE_OPTIONS, encoder.trackTitleMode, (id) => encoder.setTrackTitleMode(id as TrackTitleMode))}
    {@render choice("Chapitres", CHAPTERS_OPTIONS, encoder.chaptersMode, (id) => encoder.setChaptersMode(id as ChaptersMode))}
    {@render choice("Tags globaux", METADATA_OPTIONS, encoder.metadataMode, (id) => encoder.setMetadataMode(id as MetadataMode))}
    {@render choice("Pièces jointes", ATTACHMENTS_OPTIONS, encoder.attachmentsMode, (id) => encoder.setAttachmentsMode(id as AttachmentsMode),
      encoder.attachmentsMode === "keep" && encoder.container === "mp4" ? "Le MP4 ne les gère pas : choisissez MKV pour les garder" : "")}
    <ServiceRow label="Mémoriser ces informations" detail={includeMetadata ? "Ce préréglage garde les siennes" : "Coupé : les choix communs s'appliquent"} scope={scopeOf(includeMetadata)}>
      <Switch checked={includeMetadata} label="Mémoriser ces informations avec ce préréglage" onchange={(v) => oninclude?.("metadata", v)} />
    </ServiceRow>
  {/snippet}
</PresetCols>

<style>
  .icon-grid { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
  /* Pastilles rendues par <Button variant="bare"> : ciblées en :global sous .icon-grid. */
  .icon-grid :global(.btn-bare.icon-choice) {
    display: inline-flex; align-items: center; justify-content: center; width: var(--ctl-h-md); height: var(--ctl-h-md);
    border: 1px solid var(--color-border2); border-radius: var(--r-ctl); background: var(--color-field); color: var(--color-subtext);
  }
  .icon-grid :global(.btn-bare.icon-choice:hover) { color: var(--color-text); border-color: var(--color-subtext2); }
  .icon-grid :global(.btn-bare.icon-choice--on) { color: var(--color-text); border-color: var(--color-accent); background: var(--color-muted); }
</style>
