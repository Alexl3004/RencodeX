<!--
  PisteGroup — un fichier cible dans la vue multi de l'onglet Pistes (lot B2b-3b).
  En-tête cliquable (replie / déplie le groupe) : nom (tronqué, infobulle), taille, nombre de pistes,
  avertissements (omis à zéro) ; bouton « Éditer » à droite (« Éditer ce fichier » : bascule en mono).
  Pistes : PisteTable sans sélection : mêmes colonnes qu'en mono ; Copier / Défaut / Forcé éditables si `editable`.
  L'avertissement reste visible sur chaque ligne (icône + infobulle), comme en mono.
  Écart avec la spec (additions optionnelles, nécessaires aux modes Source / Différences et aux infobulles) :
  `before` (vues source par index de flux) et `warningsOf` (messages d'une piste).
  En-tête sur deux lignes (nom / méta) : à 320 px, une seule ligne ne laisserait rien au nom.
-->
<script lang="ts">
  import { ChevronDown, Pencil } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { slide } from "svelte/transition";
  import { motionMs } from "#lib/motion";
  import PisteTable from "./PisteTable.svelte";
  import ExternalSubRows from "./ExternalSubRows.svelte";
  import type { ExternalSubRow } from "#lib/inspector/externalSubsModel";
  import type { PisteCardMode, TrackFlag } from "#lib/inspector/pisteCardModel";
  import type { PisteExtraCells } from "#lib/inspector/pisteColumns";
  import type { TrackView } from "#lib/inspector/tracksModel";
  import type { AppFile } from "#lib/stores/types";

  type Props = {
    file: AppFile;
    tracks: TrackView[];
    mode: PisteCardMode;
    expanded: boolean;
    onToggleGroup: () => void;
    onEditFile: () => void;
    warningsCount: number;
    /** Taille déjà formatée par le parent. */
    size: string;
    before?: ReadonlyMap<number, TrackView>;
    /** Valeurs des colonnes élargies du tableau (inspecteur large). */
    extras?: ReadonlyMap<number, PisteExtraCells>;
    warningsOf?: (track: TrackView) => readonly string[];
    /** Sous-titres externes du fichier (lecture seule en multi : « Éditer » bascule en mono pour les retirer). */
    externalSubs?: readonly ExternalSubRow[];
    /** Nombre de pistes du fichier avant filtrage (l'en-tête annonce le fichier, pas le filtre). */
    trackTotal?: number;
    /** Édition inline (case Copier, Défaut / Forcé) : fichier « prêt » uniquement. */
    editable?: boolean;
    onIncludedChange?: (track: TrackView, included: boolean) => void;
    onFlagChange?: (track: TrackView, flag: TrackFlag, value: boolean) => void;
  };

  let {
    file, tracks, mode, expanded, onToggleGroup, onEditFile, warningsCount, size, before, extras, warningsOf, trackTotal,
    editable = false, onIncludedChange, onFlagChange, externalSubs = [],
  }: Props = $props();

  let width = $state(0);
  const compact = $derived(width > 0 && width < 340);
  const total = $derived(trackTotal ?? tracks.length);
  const meta = $derived(
    `${size} · ${total} piste${total > 1 ? "s" : ""}${warningsCount > 0 ? ` · ${warningsCount} avertissement${warningsCount > 1 ? "s" : ""}` : ""}`,
  );
  const bodyId = $derived(`groupe-${file.path}`.replace(/\s+/g, "_"));
</script>

<section class="grp" bind:clientWidth={width} aria-label={file.filename}>
  <div class="grp-head">
    <Button
      variant="ghost"
      size="sm"
      class="min-w-0 flex-1"
      aria-expanded={expanded}
      aria-controls={bodyId}
      onclick={onToggleGroup}
    >
      <span class="flex w-full min-w-0 items-center gap-2 text-left">
        <ChevronDown
          size={14}
          aria-hidden="true"
          class={["shrink-0 text-subtext transition-transform", !expanded && "-rotate-90"]}
        />
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="truncate text-body" title={file.filename}>{file.filename}</span>
          <span class="truncate text-meta text-subtext" title={meta}>
            {size} · {total} piste{total > 1 ? "s" : ""}{#if warningsCount > 0}
              · <span class="text-warning">{warningsCount} avertissement{warningsCount > 1 ? "s" : ""}</span>{/if}
          </span>
        </span>
      </span>
    </Button>

    <Button
      variant="ghost"
      size="sm"
      class="shrink-0"
      title="Éditer ce fichier"
      aria-label={`Éditer ${file.filename}`}
      onclick={onEditFile}
    >
      <Pencil size={14} aria-hidden="true" />{#if !compact}Éditer{/if}
    </Button>
  </div>

  {#if expanded}
    <div id={bodyId} class="flex flex-col" transition:slide={{ duration: motionMs(120) }}>
      <PisteTable {tracks} {mode} {before} {extras} {warningsOf} {editable} {onIncludedChange} {onFlagChange} label={`Pistes de ${file.filename}`} />
      <ExternalSubRows rows={externalSubs} />
    </div>
  {/if}
</section>

<style>
  /* Groupe par fichier : même gabarit que les sections de l'onglet Commande (pleine largeur, filet fin). */
  .grp { border-bottom: 1px solid var(--row-line); }
  .grp-head { display: flex; align-items: center; gap: var(--sp-3); padding: 0 var(--sp-4) 0 var(--sp-3); background: var(--sub-head-bg); min-height: 40px; }
  .grp-head :global(.btn) { border-radius: 0; }
</style>