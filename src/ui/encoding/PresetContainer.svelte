<script lang="ts">
  import { OUTPUT_HELP } from "#lib/ui/settingsHelp";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type {
    AttachmentsMode,
    ChaptersMode,
    EncoderTagMode,
    MetadataMode,
    TitleMode,
    TrackTitleMode,
  } from "#lib/stores/types";
  import {
    TITLE_OPTIONS,
    ENCODER_OPTIONS,
    TRACK_TITLE_OPTIONS,
    CHAPTERS_OPTIONS,
    METADATA_OPTIONS,
    ATTACHMENTS_OPTIONS,
  } from "#lib/stores/encoding/outputMetadata";
  import { Check } from "@lucide/svelte";
  import { Badge, Button, Note, Segmented, SettingGroup, SettingRow, Switch } from "#components/base";

  let {
    includeContainer = false,
    includeMetadata = false,
    part = "all",
    oninclude,
  }: {
    /** « format » : Format de sortie seul ; « metadata » : Métadonnées seules ; « all » : les deux (éditeur : une section chacun). */
    part?: "all" | "format" | "metadata";
    /** Mémoriser le conteneur de sortie avec le préréglage. */
    includeContainer?: boolean;
    /** Mémoriser les métadonnées de sortie avec le préréglage. */
    includeMetadata?: boolean;
    /** « Mémoriser » actionné à la main. */
    oninclude?: (group: "container" | "metadata", on: boolean) => void;
  } = $props();

  let container = $derived(encoder.container);
  let titleMode = $derived(encoder.titleMode);
  let encoderTag = $derived(encoder.encoderTag);
  let trackTitleMode = $derived(encoder.trackTitleMode);
  let chaptersMode = $derived(encoder.chaptersMode);
  let metadataMode = $derived(encoder.metadataMode);
  let attachmentsMode = $derived(encoder.attachmentsMode);

  type Opt = { id: string; label: string; desc: string; badge?: string };
  type NoteInfo = { text: string; warn: boolean } | null;

  const CONTAINERS: {
    id: "mkv" | "mp4";
    format: string;
    name: string;
    badge: string;
    recommended?: boolean;
    features: string[];
  }[] = [
    {
      id: "mkv",
      format: "MKV",
      name: "Matroska",
      badge: "Recommandé",
      recommended: true,
      features: ["Sous-titres ASS natifs", "Chapitres et métadonnées", "Flux multiples"],
    },
    {
      id: "mp4",
      format: "MP4",
      name: "MPEG-4",
      badge: "Compatible",
      features: ["Apple / mobile", "Streaming HTTP natif", "Sous-titres mov_text"],
    },
  ];

  /* ── Avertissements contextuels ─────────────────────────────────────────── */

  let trackNote = $derived<NoteInfo>(
    trackTitleMode === "normalize"
      ? {
          text: "Exemple : « Français 5.1 », « Anglais 2.0 ». La langue suit celle retenue pour la piste (« und » corrigée à la main incluse). Langue inconnue : titre d'origine gardé. Vidéo : « 1080p HEVC » ou « 1080p H.264 » (résolution + codec de la sortie).",
          warn: false,
        }
      : null,
  );
  let chaptersNote = $derived<NoteInfo>(
    chaptersMode === "remove"
      ? { text: "Aucun chapitre dans la sortie. Le fichier source n'est pas modifié.", warn: true }
      : null,
  );
  let metadataNote = $derived<NoteInfo>(
    metadataMode === "clear"
      ? {
          text: "Même le titre est effacé (sauf si « Titre du fichier » en impose un). La source n'est pas modifiée.",
          warn: true,
        }
      : metadataMode === "title_only"
        ? {
            text: "Le titre est lu dans la source. Si « Titre du fichier » le vide ou le remplace, ce réglage prévaut.",
            warn: false,
          }
        : null,
  );
  let attachmentsNote = $derived<NoteInfo>(
    attachmentsMode === "keep" && container === "mp4"
      ? {
          text: "Le MP4 ne supporte pas les pièces jointes : elles ne seront pas reprises. Choisissez MKV pour les conserver.",
          warn: true,
        }
      : null,
  );
</script>

<!-- Un réglage : libellé + sélecteur segmenté ; description de l'option active et mise en garde dessous. -->
{#snippet field(
  title: string,
  hint: string,
  options: readonly Opt[],
  value: string,
  select: (id: string) => void,
  note: NoteInfo = null,
)}
  {@const current = options.find((o) => o.id === value)}
  <SettingRow {title} description={hint}>
    <Segmented {options} {value} onchange={select} label={title} />
    {#snippet below()}
      {#if current}<p class="current" aria-live="polite">{current.desc}</p>{/if}
      {#if note}<Note tone={note.warn ? "warn" : "info"}>{note.text}</Note>{/if}
    {/snippet}
  </SettingRow>
{/snippet}

<!-- Conteneur du préréglage : format + métadonnées de sortie, avec les interrupteurs « mémoriser ».
     « Si la sortie existe déjà » est global : Fichier › Dossiers et chemins (OutputExistsGroup). -->
{#if part !== "metadata"}
  <SettingGroup title="Format de sortie" description="Extension du fichier produit : .{container}">
    <SettingRow title="Conteneur de sortie" help={OUTPUT_HELP.container} description="MKV garde tout ; MP4 est plus compatible." stacked>
      <div class="formats" role="radiogroup" aria-label="Format de sortie">
        {#each CONTAINERS as c (c.id)}
          {@const on = container === c.id}
          <Button
            variant="bare"
            role="radio"
            aria-checked={on}
            class="format {on ? 'format--on' : ''}"
            onclick={() => encoder.setContainer(c.id)}
          >
            <span class="format-top">
              <span class="format-name">{c.format}</span>
              <span class="format-sub">{c.name}</span>
              <Badge tone={c.recommended ? "success" : "muted"}>{c.badge}</Badge>
            </span>
            <ul class="format-features">
              {#each c.features as f (f)}
                <li><Check class="ico-sm" aria-hidden="true" />{f}</li>
              {/each}
            </ul>
          </Button>
        {/each}
      </div>
      {#snippet below()}
        {#if container === "mp4"}
          <Note tone="warn">
            Les sous-titres ASS avancés seront convertis en mov_text — certains styles peuvent être perdus.
          </Note>
        {/if}
      {/snippet}
    </SettingRow>
    <SettingRow title="Mémoriser avec ce préréglage" description={includeContainer ? "Appliqué à chaque activation du préréglage." : "Conteneur commun aux préréglages qui n'ont pas le leur."}>
      <Switch checked={includeContainer} label="Mémoriser le conteneur de sortie" onchange={(v) => oninclude?.("container", v)} />
    </SettingRow>
  </SettingGroup>
{/if}

{#if part !== "format"}
  <SettingGroup title="Métadonnées de sortie" description="Titre, encodeur, pistes, chapitres, tags, pièces jointes.">
    {@render field("Titre du fichier", "Affiché par certains lecteurs à la place du nom.", TITLE_OPTIONS, titleMode, (id) => encoder.setTitleMode(id as TitleMode))}
    {@render field("Mention de l'encodeur", "Logiciel indiqué comme producteur du fichier.", ENCODER_OPTIONS, encoderTag, (id) => encoder.setEncoderTag(id as EncoderTagMode))}
    {@render field("Titres des pistes", "Audio : visibles dans le menu de langues. Vidéo : effacés ou « 1080p HEVC » / « 1080p H.264 ». Sous-titres jamais modifiés.", TRACK_TITLE_OPTIONS, trackTitleMode, (id) => encoder.setTrackTitleMode(id as TrackTitleMode), trackNote)}
    {@render field("Chapitres", "Marqueurs de navigation du fichier source.", CHAPTERS_OPTIONS, chaptersMode, (id) => encoder.setChaptersMode(id as ChaptersMode), chaptersNote)}
    {@render field("Tags globaux", "Titre, date de création, commentaire… Pistes non touchées.", METADATA_OPTIONS, metadataMode, (id) => encoder.setMetadataMode(id as MetadataMode), metadataNote)}
    {@render field("Pièces jointes", "Polices des sous-titres ASS, jaquette. Sans polices, ASS dégradé.", ATTACHMENTS_OPTIONS, attachmentsMode, (id) => encoder.setAttachmentsMode(id as AttachmentsMode), attachmentsNote)}
    <SettingRow title="Mémoriser avec ce préréglage" description={includeMetadata ? "Appliquées à chaque activation du préréglage." : "Métadonnées communes aux préréglages qui n'ont pas les leurs."}>
      <Switch checked={includeMetadata} label="Mémoriser les métadonnées de sortie" onchange={(v) => oninclude?.("metadata", v)} />
    </SettingRow>
  </SettingGroup>
{/if}


<style>
  .current { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  .formats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-4); width: 100%; }
  /* Cartes rendues par <Button variant="bare"> : ciblées en :global sous .formats. */
  .formats :global(.btn-bare.format) {
    display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-5) var(--sp-5);
    text-align: left;
    border: 1px solid var(--color-border2); border-radius: var(--r-ctl); background: var(--color-field);
    transition: border-color calc(0.12s * var(--motion-scale, 1)) var(--ease), background calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .formats :global(.btn-bare.format:hover:not(.format--on)) { border-color: var(--color-subtext2); }
  .formats :global(.btn-bare.format--on) { border-color: var(--color-accent); background: var(--color-muted); }
  .format-top { display: flex; align-items: baseline; gap: var(--sp-4); min-width: 0; }
  .format-name { font-size: var(--fs-lg); font-weight: 700; line-height: 1; color: var(--color-subtext); }
  :global(.btn-bare.format--on) .format-name { color: var(--color-text); }
  .format-sub { flex: 1; min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .format-features { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
  .format-features li { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }
  .format-features :global(svg) { flex-shrink: 0; color: var(--color-subtext2); }
  :global(.btn-bare.format--on) .format-features :global(svg) { color: var(--color-text); }


  @media (max-width: 560px) { .formats { grid-template-columns: 1fr; } }
</style>
