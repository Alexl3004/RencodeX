<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import type {
    AttachmentsMode,
    ChaptersMode,
    EncoderTagMode,
    MetadataMode,
    OutputExistsPolicy,
    TitleMode,
    TrackTitleMode,
  } from "$lib/stores/types";
  import {
    TITLE_OPTIONS,
    ENCODER_OPTIONS,
    TRACK_TITLE_OPTIONS,
    CHAPTERS_OPTIONS,
    METADATA_OPTIONS,
    ATTACHMENTS_OPTIONS,
  } from "$lib/stores/encoding/outputMetadata";
  import { Check } from "@lucide/svelte";
  import { Badge, Note, Segmented, SettingGroup, SettingPage, SettingRow } from "$components/base";

  let container = $derived(encoder.container);
  let onExists = $derived(encoder.onOutputExists);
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

  const EXISTS_OPTIONS: Opt[] = [
    {
      id: "skip",
      label: "Ignorer",
      badge: "Par défaut",
      desc: "Le fichier est marqué « Ignoré » et rien n'est écrasé. « Réessayer » le relance une fois la sortie supprimée.",
    },
    {
      id: "number",
      label: "Numéroter",
      desc: "Écrit « nom (1).mkv », « nom (2).mkv »… à côté de l'existant, qui n'est jamais touché.",
    },
    {
      id: "overwrite",
      label: "Écraser",
      desc: "Remplace la sortie existante. Irréversible : l'ancien fichier est perdu.",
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
  let existsNote = $derived<NoteInfo>(
    onExists === "overwrite"
      ? {
          text: "Un fichier source n'est jamais écrasé, et deux fichiers de la file visant le même nom restent refusés.",
          warn: true,
        }
      : onExists === "number"
        ? { text: "Les doublons entre fichiers de la même file sont aussi numérotés.", warn: false }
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

<SettingPage
  title="Conteneur"
  description="Le conteneur détermine quels types de pistes et métadonnées peuvent être inclus."
>
  <SettingGroup title="Format de sortie" description="Extension du fichier produit : .{container}">
    <SettingRow title="Conteneur de sortie" description="MKV garde tout ; MP4 est plus compatible." stacked>
      <div class="formats" role="radiogroup" aria-label="Format de sortie">
        {#each CONTAINERS as c (c.id)}
          {@const on = container === c.id}
          <button
            type="button"
            role="radio"
            aria-checked={on}
            class="format"
            class:format--on={on}
            onclick={() => encoder.setContainer(c.id)}
          >
            <span class="format-top">
              <span class="format-name">{c.format}</span>
              <span class="format-sub">{c.name}</span>
              <Badge tone={c.recommended ? "success" : "muted"}>{c.badge}</Badge>
            </span>
            <ul class="format-features">
              {#each c.features as f (f)}
                <li><Check size={11} aria-hidden="true" />{f}</li>
              {/each}
            </ul>
          </button>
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
  </SettingGroup>

  <SettingGroup title="Métadonnées de sortie" description="Mémorisables par préréglage.">
    {@render field("Titre du fichier", "Affiché par certains lecteurs à la place du nom.", TITLE_OPTIONS, titleMode, (id) => encoder.setTitleMode(id as TitleMode))}
    {@render field("Mention de l'encodeur", "Logiciel indiqué comme producteur du fichier.", ENCODER_OPTIONS, encoderTag, (id) => encoder.setEncoderTag(id as EncoderTagMode))}
    {@render field("Titres des pistes", "Audio : visibles dans le menu de langues. Vidéo : effacés ou « 1080p HEVC » / « 1080p H.264 ». Sous-titres jamais modifiés.", TRACK_TITLE_OPTIONS, trackTitleMode, (id) => encoder.setTrackTitleMode(id as TrackTitleMode), trackNote)}
    {@render field("Chapitres", "Marqueurs de navigation du fichier source.", CHAPTERS_OPTIONS, chaptersMode, (id) => encoder.setChaptersMode(id as ChaptersMode), chaptersNote)}
    {@render field("Tags globaux", "Titre, date de création, commentaire… Pistes non touchées.", METADATA_OPTIONS, metadataMode, (id) => encoder.setMetadataMode(id as MetadataMode), metadataNote)}
    {@render field("Pièces jointes", "Polices des sous-titres ASS, jaquette. Sans polices, ASS dégradé.", ATTACHMENTS_OPTIONS, attachmentsMode, (id) => encoder.setAttachmentsMode(id as AttachmentsMode), attachmentsNote)}
  </SettingGroup>

  <SettingGroup title="Si la sortie existe déjà">
    {@render field("Fichier du même nom", "Comportement quand le dossier de sortie contient déjà le fichier.", EXISTS_OPTIONS, onExists, (id) => encoder.setOnOutputExists(id as OutputExistsPolicy), existsNote)}
  </SettingGroup>
</SettingPage>

<style>
  .current { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  .formats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; width: 100%; }
  .format {
    display: flex; flex-direction: column; gap: 10px; padding: 12px 14px;
    text-align: left; cursor: pointer; font-family: inherit;
    border: 1px solid var(--color-border2); border-radius: var(--r-ctl); background: var(--color-field);
    transition: border-color calc(0.12s * var(--motion-scale, 1)) var(--ease), background calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .format:hover:not(.format--on) { border-color: var(--color-subtext2); }
  .format--on { border-color: var(--color-accent); background: var(--color-muted); }
  .format-top { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
  .format-name { font-size: var(--fs-lg); font-weight: 700; line-height: 1; color: var(--color-subtext); }
  .format--on .format-name { color: var(--color-text); }
  .format-sub { flex: 1; min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .format-features { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .format-features li { display: flex; align-items: center; gap: 6px; font-size: var(--fs-xs); color: var(--color-subtext); }
  .format-features :global(svg) { flex-shrink: 0; color: var(--color-subtext2); }
  .format--on .format-features :global(svg) { color: var(--color-text); }

  .format:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }

  @media (max-width: 560px) { .formats { grid-template-columns: 1fr; } }
</style>
