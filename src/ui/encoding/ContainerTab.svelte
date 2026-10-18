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
  import { Check, Info, TriangleAlert } from "@lucide/svelte";

  let container = $derived(encoder.container);
  let onExists = $derived(encoder.onOutputExists);
  let titleMode = $derived(encoder.titleMode);
  let encoderTag = $derived(encoder.encoderTag);
  let trackTitleMode = $derived(encoder.trackTitleMode);
  let chaptersMode = $derived(encoder.chaptersMode);
  let metadataMode = $derived(encoder.metadataMode);
  let attachmentsMode = $derived(encoder.attachmentsMode);

  type SubId = "format" | "metadata" | "output";
  const SUBS: { id: SubId; label: string }[] = [
    { id: "format", label: "Format" },
    { id: "metadata", label: "Métadonnées" },
    { id: "output", label: "Sortie" },
  ];
  let sub = $state<SubId>("format");

  function onTabKeydown(e: KeyboardEvent) {
    const i = SUBS.findIndex((t) => t.id === sub);
    let next = i;
    if (e.key === "ArrowRight") next = (i + 1) % SUBS.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + SUBS.length) % SUBS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = SUBS.length - 1;
    else return;
    e.preventDefault();
    sub = SUBS[next].id;
    document.getElementById(`ct-tab-${sub}`)?.focus();
  }

  type Opt = { id: string; label: string; desc: string; badge?: string };
  type Note = { text: string; warn: boolean } | null;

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

  let trackNote = $derived<Note>(
    trackTitleMode === "normalize"
      ? {
          text: "Exemple : « Français 5.1 », « Anglais 2.0 ». La langue suit celle retenue pour la piste (« und » corrigée à la main incluse). Langue inconnue : titre d'origine gardé. Vidéo : « 1080p HEVC » (résolution + codec de la sortie).",
          warn: false,
        }
      : null,
  );
  let chaptersNote = $derived<Note>(
    chaptersMode === "remove"
      ? { text: "Aucun chapitre dans la sortie. Le fichier source n'est pas modifié.", warn: true }
      : null,
  );
  let metadataNote = $derived<Note>(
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
  let attachmentsNote = $derived<Note>(
    attachmentsMode === "keep" && container === "mp4"
      ? {
          text: "Le MP4 ne supporte pas les pièces jointes : elles ne seront pas reprises. Choisissez MKV pour les conserver.",
          warn: true,
        }
      : null,
  );
  let existsNote = $derived<Note>(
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

<!-- Un réglage : libellé + sélecteur segmenté + description de l'option active -->
{#snippet field(
  title: string,
  hint: string,
  options: readonly Opt[],
  value: string,
  select: (id: string) => void,
  note: Note = null,
  dangerId?: string,
)}
  {@const current = options.find((o) => o.id === value)}
  <div class="field">
    <div class="field-head">
      <span class="field-title">{title}</span>
      <span class="field-hint">{hint}</span>
    </div>

    <div class="seg" role="radiogroup" aria-label={title}>
      {#each options as opt (opt.id)}
        <button
          type="button"
          role="radio"
          aria-checked={value === opt.id}
          class="seg-btn"
          class:seg-btn--on={value === opt.id}
          class:seg-btn--danger={opt.id === dangerId}
          title={opt.badge ? `${opt.label} (${opt.badge.toLowerCase()})` : opt.label}
          onclick={() => select(opt.id)}>{opt.label}</button
        >
      {/each}
    </div>

    {#if current}
      <p class="current" aria-live="polite">{current.desc}</p>
    {/if}
    {#if note}
      <p class="note" class:note--warn={note.warn} role={note.warn ? "alert" : "note"}>
        {#if note.warn}<TriangleAlert size={12} aria-hidden="true" />{:else}<Info
            size={12}
            aria-hidden="true"
          />{/if}
        <span>{note.text}</span>
      </p>
    {/if}
  </div>
{/snippet}

<section class="tab">
  <header class="head">
    <h2 class="title">Conteneur</h2>
    <p class="desc">
      Le conteneur détermine quels types de pistes et métadonnées peuvent être inclus.
    </p>
  </header>

  <div class="subtabs" role="tablist" aria-label="Sections du conteneur" tabindex="-1" onkeydown={onTabKeydown}>
    {#each SUBS as t (t.id)}
      {@const selected = sub === t.id}
      <button
        type="button"
        role="tab"
        id={`ct-tab-${t.id}`}
        aria-selected={selected}
        aria-controls="ct-panel"
        tabindex={selected ? 0 : -1}
        class="subtab"
        class:subtab--on={selected}
        onclick={() => (sub = t.id)}>{t.label}</button
      >
    {/each}
  </div>

  <div id="ct-panel" class="panel" role="tabpanel" aria-labelledby={`ct-tab-${sub}`}>
  {#if sub === "format"}
  <!-- ── Format ────────────────────────────────────────────────────────────── -->
  <div class="block">
    <div class="block-head">
      <h3 class="block-title">Format de sortie</h3>
      <span class="summary">.{container}</span>
    </div>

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
            <span class="tag" class:tag--ok={c.recommended}>{c.badge}</span>
          </span>
          <ul class="format-features">
            {#each c.features as f (f)}
              <li><Check size={11} aria-hidden="true" />{f}</li>
            {/each}
          </ul>
        </button>
      {/each}
    </div>

    {#if container === "mp4"}
      <p class="note note--warn note--box" role="alert">
        <TriangleAlert size={12} aria-hidden="true" />
        <span
          >Les sous-titres ASS avancés seront convertis en mov_text — certains styles peuvent être
          perdus.</span
        >
      </p>
    {/if}
  </div>

  {:else if sub === "metadata"}
  <!-- ── Métadonnées ───────────────────────────────────────────────────────── -->
  <div class="block">
    <div class="block-head">
      <h3 class="block-title">Métadonnées de sortie</h3>
      <span class="summary">mémorisables par préréglage</span>
    </div>

    <div class="card">
      {@render field(
        "Titre du fichier",
        "Affiché par certains lecteurs à la place du nom.",
        TITLE_OPTIONS,
        titleMode,
        (id) => encoder.setTitleMode(id as TitleMode),
      )}
      {@render field(
        "Mention de l'encodeur",
        "Logiciel indiqué comme producteur du fichier.",
        ENCODER_OPTIONS,
        encoderTag,
        (id) => encoder.setEncoderTag(id as EncoderTagMode),
      )}
      {@render field(
        "Titres des pistes",
        "Audio : visibles dans le menu de langues. Vidéo : effacés ou « 1080p HEVC ». Sous-titres jamais modifiés.",
        TRACK_TITLE_OPTIONS,
        trackTitleMode,
        (id) => encoder.setTrackTitleMode(id as TrackTitleMode),
        trackNote,
      )}
      {@render field(
        "Chapitres",
        "Marqueurs de navigation du fichier source.",
        CHAPTERS_OPTIONS,
        chaptersMode,
        (id) => encoder.setChaptersMode(id as ChaptersMode),
        chaptersNote,
      )}
      {@render field(
        "Tags globaux",
        "Titre, date de création, commentaire… Pistes non touchées.",
        METADATA_OPTIONS,
        metadataMode,
        (id) => encoder.setMetadataMode(id as MetadataMode),
        metadataNote,
      )}
      {@render field(
        "Pièces jointes",
        "Polices des sous-titres ASS, jaquette. Sans polices, ASS dégradé.",
        ATTACHMENTS_OPTIONS,
        attachmentsMode,
        (id) => encoder.setAttachmentsMode(id as AttachmentsMode),
        attachmentsNote,
      )}
    </div>
  </div>

  {:else}
  <!-- ── Sortie déjà existante ─────────────────────────────────────────────── -->
  <div class="block">
    <div class="block-head">
      <h3 class="block-title">Si la sortie existe déjà</h3>
    </div>

    <div class="card">
      {@render field(
        "Fichier du même nom",
        "Comportement quand le dossier de sortie contient déjà le fichier.",
        EXISTS_OPTIONS,
        onExists,
        (id) => encoder.setOnOutputExists(id as OutputExistsPolicy),
        existsNote,
        "overwrite",
      )}
    </div>
  </div>
  {/if}
  </div>
</section>

<style>
  .tab { padding: 24px 28px; max-width: 660px; display: flex; flex-direction: column; gap: 22px; }
  .head { padding-bottom: 2px; }
  .title { margin: 0 0 4px; font-size: var(--fs-lg); font-weight: 600; letter-spacing: -0.02em; color: var(--color-text); }
  .desc { margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); }

  .subtabs { display: flex; gap: 2px; margin-bottom: -8px; border-bottom: 1px solid var(--color-border); }
  .subtab {
    position: relative; padding: 8px 14px; border: none; background: transparent; cursor: pointer;
    font-size: var(--fs-sm); font-weight: 500; color: var(--color-subtext);
    transition: color calc(0.12s * var(--motion-scale, 1));
  }
  .subtab::after {
    content: ""; position: absolute; left: 8px; right: 8px; bottom: -1px; height: 2px; border-radius: 2px;
    background: transparent; transition: background calc(0.12s * var(--motion-scale, 1));
  }
  .subtab:hover:not(.subtab--on) { color: var(--color-text); }
  .subtab--on { color: var(--color-text); }
  .subtab--on::after { background: var(--color-accent); }
  .panel { display: flex; flex-direction: column; gap: 22px; }

  .block { display: flex; flex-direction: column; gap: 10px; }
  .block-head { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 4px 12px; }
  .block-title { margin: 0; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .summary { font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext2); }

  /* Conteneur */
  .formats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .format {
    display: flex; flex-direction: column; gap: 10px; padding: 12px 14px;
    text-align: left; cursor: pointer;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface);
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .format:hover:not(.format--on) { border-color: var(--color-subtext2); }
  .format--on {
    border-color: color-mix(in srgb, var(--color-accent) 60%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 7%, var(--color-surface));
  }
  .format-top { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
  .format-name { font-family: var(--font-mono), monospace; font-size: 18px; font-weight: 700; line-height: 1; color: var(--color-subtext); }
  .format--on .format-name { color: var(--color-accent); }
  .format-sub { flex: 1; min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .format-features { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .format-features li { display: flex; align-items: center; gap: 6px; font-size: var(--fs-xs); color: var(--color-subtext); }
  .format-features :global(svg) { flex-shrink: 0; color: var(--color-subtext2); }
  .format--on .format-features :global(svg) { color: var(--color-accent); }

  .tag {
    padding: 0 6px; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); line-height: 1.6;
    color: var(--color-subtext2); border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-panel); white-space: nowrap;
  }
  .tag--ok {
    color: var(--color-success);
    border-color: color-mix(in srgb, var(--color-success) 30%, var(--color-border));
    background: color-mix(in srgb, var(--color-success) 8%, var(--color-panel));
  }

  /* Carte de réglages */
  .card { display: flex; flex-direction: column; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); overflow: hidden; }
  .field { display: flex; flex-direction: column; gap: 7px; padding: 11px 14px; }
  .field + .field { border-top: 1px solid var(--color-border); }
  .field-head { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 2px 12px; }
  .field-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .field-hint { font-size: var(--fs-xs); color: var(--color-subtext2); }

  .seg { display: flex; width: 100%; border: 1px solid var(--color-border); border-radius: var(--radius-sm); overflow: hidden; background: var(--color-panel); }
  .seg-btn {
    flex: 1 1 0; min-width: 0; padding: 5px 10px; border: none; background: transparent; cursor: pointer;
    color: var(--color-subtext); font-size: var(--fs-xs); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    transition: background calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn + .seg-btn { border-left: 1px solid var(--color-border); }
  .seg-btn:hover:not(.seg-btn--on) { color: var(--color-text); background: color-mix(in srgb, var(--color-text) 5%, transparent); }
  .seg-btn--on { color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 12%, var(--color-panel)); }
  .seg-btn--on.seg-btn--danger { color: var(--color-danger); background: color-mix(in srgb, var(--color-danger) 12%, var(--color-panel)); }

  .current { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  .note { display: flex; align-items: flex-start; gap: 6px; margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext2); }
  .note :global(svg) { flex-shrink: 0; margin-top: 3px; }
  .note--warn { color: color-mix(in srgb, var(--color-warning) 65%, var(--color-subtext)); }
  .note--warn :global(svg) { color: var(--color-warning); }
  .note--box {
    padding: 8px 12px; border: 1px solid color-mix(in srgb, var(--color-warning) 25%, var(--color-border));
    border-radius: var(--radius-sm); background: color-mix(in srgb, var(--color-warning) 5%, var(--color-surface));
  }

  :is(.format, .seg-btn, .subtab):focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }

  @media (max-width: 560px) {
    .formats { grid-template-columns: 1fr; }
    .seg { flex-wrap: wrap; }
    .seg-btn { flex: 1 1 40%; }
  }
</style>