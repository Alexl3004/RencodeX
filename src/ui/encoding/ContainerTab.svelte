<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";

  import type { OutputExistsPolicy } from "$lib/stores/types";
  import {
    TITLE_OPTIONS,
    ENCODER_OPTIONS,
    TRACK_TITLE_OPTIONS,
    CHAPTERS_OPTIONS,
    METADATA_OPTIONS,
    ATTACHMENTS_OPTIONS,
  } from "$lib/stores/encoding/outputMetadata";

  let container = $derived(encoder.container);
  let onExists = $derived(encoder.onOutputExists);
  let titleMode = $derived(encoder.titleMode);
  let encoderTag = $derived(encoder.encoderTag);
  let trackTitleMode = $derived(encoder.trackTitleMode);
  let chaptersMode = $derived(encoder.chaptersMode);
  let metadataMode = $derived(encoder.metadataMode);
  let attachmentsMode = $derived(encoder.attachmentsMode);

  const EXISTS_OPTIONS: { id: OutputExistsPolicy; label: string; desc: string; badge?: string }[] = [
    {
      id: "skip",
      label: "Ignorer",
      badge: "Par défaut",
      desc: "Le fichier est marqué « Ignoré » et rien n'est écrasé. « Réessayer » le relance une fois la sortie supprimée.",
    },
    {
      id: "number",
      label: "Numéroter automatiquement",
      desc: "Écrit « nom (1).mkv », « nom (2).mkv »… à côté de l'existant, qui n'est jamais touché.",
    },
    {
      id: "overwrite",
      label: "Écraser",
      desc: "Remplace la sortie existante. Irréversible : l'ancien fichier est perdu.",
    },
  ];
</script>

<section class="tab">
  <header class="tab-header">
    <h2 class="tab-title">Conteneur</h2>
    <p class="tab-desc">
      Le conteneur détermine quels types de pistes et métadonnées peuvent être inclus.
    </p>
  </header>

  <div class="container-grid">
    <button
      type="button"
      class="container-card {container === 'mkv' ? 'container-card--active' : ''}"
      onclick={() => encoder.setContainer("mkv")}
    >
      <div class="cc-top">
        <span class="cc-format">MKV</span>
        <span class="cc-name">Matroska</span>
        <span class="cc-badge cc-badge--rec">Recommandé</span>
      </div>
      <ul class="cc-features">
        <li>Sous-titres ASS natifs</li>
        <li>Chapitres et métadonnées</li>
        <li>Flux multiples</li>
      </ul>
    </button>

    <button
      type="button"
      class="container-card {container === 'mp4' ? 'container-card--active' : ''}"
      onclick={() => encoder.setContainer("mp4")}
    >
      <div class="cc-top">
        <span class="cc-format">MP4</span>
        <span class="cc-name">MPEG-4</span>
        <span class="cc-badge">Compatible</span>
      </div>
      <ul class="cc-features">
        <li>Apple / mobile</li>
        <li>Streaming HTTP natif</li>
        <li>Sous-titres mov_text</li>
      </ul>
    </button>
  </div>

  {#if container === "mp4"}
    <div class="callout callout--warn">
      Les sous-titres ASS avancés seront convertis en mov_text — certains styles peuvent être perdus.
    </div>
  {/if}

  <!-- Titre du fichier -->
  <div class="exists-block">
    <h3 class="exists-title">Titre du fichier</h3>
    <p class="exists-desc">
      La métadonnée « titre » du fichier de sortie, affichée par certains lecteurs à la place du nom.
    </p>

    <div class="exists-list" role="radiogroup" aria-label="Titre du fichier">
      {#each TITLE_OPTIONS as opt (opt.id)}
        <button
          type="button"
          role="radio"
          aria-checked={titleMode === opt.id}
          class="exists-opt {titleMode === opt.id ? 'exists-opt--active' : ''}"
          onclick={() => encoder.setTitleMode(opt.id)}
        >
          <span class="exists-radio" aria-hidden="true"></span>
          <span class="exists-text">
            <span class="exists-label">
              {opt.label}
              {#if opt.badge}<span class="cc-badge">{opt.badge}</span>{/if}
            </span>
            <span class="exists-opt-desc">{opt.desc}</span>
          </span>
        </button>
      {/each}
    </div>
  </div>

  <!-- Mention « encodeur » -->
  <div class="exists-block">
    <h3 class="exists-title">Mention de l'encodeur</h3>
    <p class="exists-desc">
      Ce que le fichier de sortie indique sur le logiciel qui l'a produit.
    </p>

    <div class="exists-list" role="radiogroup" aria-label="Mention de l'encodeur">
      {#each ENCODER_OPTIONS as opt (opt.id)}
        <button
          type="button"
          role="radio"
          aria-checked={encoderTag === opt.id}
          class="exists-opt {encoderTag === opt.id ? 'exists-opt--active' : ''}"
          onclick={() => encoder.setEncoderTag(opt.id)}
        >
          <span class="exists-radio" aria-hidden="true"></span>
          <span class="exists-text">
            <span class="exists-label">
              {opt.label}
              {#if opt.badge}<span class="cc-badge">{opt.badge}</span>{/if}
            </span>
            <span class="exists-opt-desc">{opt.desc}</span>
          </span>
        </button>
      {/each}
    </div>
  </div>

  <!-- Titres des pistes audio -->
  <div class="exists-block">
    <h3 class="exists-title">Titres des pistes audio</h3>
    <p class="exists-desc">
      Le titre de chaque piste audio du fichier de sortie, affiché par les lecteurs dans leur menu de langues. Les sous-titres ne sont jamais modifiés.
    </p>

    <div class="exists-list" role="radiogroup" aria-label="Titres des pistes audio">
      {#each TRACK_TITLE_OPTIONS as opt (opt.id)}
        <button
          type="button"
          role="radio"
          aria-checked={trackTitleMode === opt.id}
          class="exists-opt {trackTitleMode === opt.id ? 'exists-opt--active' : ''}"
          onclick={() => encoder.setTrackTitleMode(opt.id)}
        >
          <span class="exists-radio" aria-hidden="true"></span>
          <span class="exists-text">
            <span class="exists-label">
              {opt.label}
              {#if opt.badge}<span class="cc-badge">{opt.badge}</span>{/if}
            </span>
            <span class="exists-opt-desc">{opt.desc}</span>
          </span>
        </button>
      {/each}
    </div>

    {#if trackTitleMode === "normalize"}
      <div class="callout">
        Exemple : « Français 5.1 », « Anglais 2.0 ». Le nom de la langue suit la langue retenue pour la piste
        (y compris une langue « und » corrigée à la main). Si la langue reste inconnue, le titre d'origine est gardé.
      </div>
    {/if}
  </div>

  <!-- Chapitres -->
  <div class="exists-block">
    <h3 class="exists-title">Chapitres</h3>
    <p class="exists-desc">
      Les marqueurs de chapitres du fichier source (navigation dans le film).
    </p>

    <div class="exists-list" role="radiogroup" aria-label="Chapitres">
      {#each CHAPTERS_OPTIONS as opt (opt.id)}
        <button
          type="button"
          role="radio"
          aria-checked={chaptersMode === opt.id}
          class="exists-opt {chaptersMode === opt.id ? 'exists-opt--active' : ''}"
          onclick={() => encoder.setChaptersMode(opt.id)}
        >
          <span class="exists-radio" aria-hidden="true"></span>
          <span class="exists-text">
            <span class="exists-label">
              {opt.label}
              {#if opt.badge}<span class="cc-badge">{opt.badge}</span>{/if}
            </span>
            <span class="exists-opt-desc">{opt.desc}</span>
          </span>
        </button>
      {/each}
    </div>

    {#if chaptersMode === "remove"}
      <div class="callout callout--warn">
        Les chapitres ne sont pas repris dans le fichier de sortie. Le fichier source n'est pas modifié.
      </div>
    {/if}
  </div>

  <!-- Tags globaux -->
  <div class="exists-block">
    <h3 class="exists-title">Tags globaux</h3>
    <p class="exists-desc">
      Les métadonnées du fichier lui-même (titre, date de création, commentaire…). Les langues et titres des pistes ne sont pas des tags globaux : ils ne sont pas touchés.
    </p>

    <div class="exists-list" role="radiogroup" aria-label="Tags globaux">
      {#each METADATA_OPTIONS as opt (opt.id)}
        <button
          type="button"
          role="radio"
          aria-checked={metadataMode === opt.id}
          class="exists-opt {metadataMode === opt.id ? 'exists-opt--active' : ''}"
          onclick={() => encoder.setMetadataMode(opt.id)}
        >
          <span class="exists-radio" aria-hidden="true"></span>
          <span class="exists-text">
            <span class="exists-label">
              {opt.label}
              {#if opt.badge}<span class="cc-badge">{opt.badge}</span>{/if}
            </span>
            <span class="exists-opt-desc">{opt.desc}</span>
          </span>
        </button>
      {/each}
    </div>

    {#if metadataMode === "clear"}
      <div class="callout callout--warn">
        Même le titre du fichier est effacé (sauf si « Titre du fichier » ci-dessus en impose un). Le fichier source n'est pas modifié.
      </div>
    {:else if metadataMode === "title_only"}
      <div class="callout">
        Le titre est lu dans le fichier source. Si « Titre du fichier » ci-dessus vide ou remplace le titre, ce réglage prévaut.
      </div>
    {/if}
  </div>

  <!-- Pièces jointes -->
  <div class="exists-block">
    <h3 class="exists-title">Pièces jointes</h3>
    <p class="exists-desc">
      Fichiers embarqués dans la source : polices des sous-titres ASS, jaquette. Sans les polices, certains sous-titres ASS s'affichent avec une police de remplacement.
    </p>

    <div class="exists-list" role="radiogroup" aria-label="Pièces jointes">
      {#each ATTACHMENTS_OPTIONS as opt (opt.id)}
        <button
          type="button"
          role="radio"
          aria-checked={attachmentsMode === opt.id}
          class="exists-opt {attachmentsMode === opt.id ? 'exists-opt--active' : ''}"
          onclick={() => encoder.setAttachmentsMode(opt.id)}
        >
          <span class="exists-radio" aria-hidden="true"></span>
          <span class="exists-text">
            <span class="exists-label">
              {opt.label}
              {#if opt.badge}<span class="cc-badge">{opt.badge}</span>{/if}
            </span>
            <span class="exists-opt-desc">{opt.desc}</span>
          </span>
        </button>
      {/each}
    </div>

    {#if attachmentsMode === "keep" && container === "mp4"}
      <div class="callout callout--warn">
        Le MP4 ne supporte pas les pièces jointes : elles ne seront pas reprises. Choisissez MKV pour les conserver.
      </div>
    {/if}
  </div>

  <div class="callout exists-block-note">
    Titre du fichier, mention de l'encodeur, titres des pistes audio, chapitres, tags globaux et pièces jointes peuvent aussi être
    mémorisés par préréglage (Préréglages › Options avancées › Métadonnées de sortie).
  </div>

  <!-- Sortie déjà existante -->
  <div class="exists-block">
    <h3 class="exists-title">Si la sortie existe déjà</h3>
    <p class="exists-desc">
      Que faire quand un fichier du même nom est déjà présent dans le dossier de sortie.
    </p>

    <div class="exists-list" role="radiogroup" aria-label="Si la sortie existe déjà">
      {#each EXISTS_OPTIONS as opt (opt.id)}
        <button
          type="button"
          role="radio"
          aria-checked={onExists === opt.id}
          class="exists-opt {onExists === opt.id ? 'exists-opt--active' : ''} {opt.id === 'overwrite' ? 'exists-opt--danger' : ''}"
          onclick={() => encoder.setOnOutputExists(opt.id)}
        >
          <span class="exists-radio" aria-hidden="true"></span>
          <span class="exists-text">
            <span class="exists-label">
              {opt.label}
              {#if opt.badge}<span class="cc-badge">{opt.badge}</span>{/if}
            </span>
            <span class="exists-opt-desc">{opt.desc}</span>
          </span>
        </button>
      {/each}
    </div>

    {#if onExists === "overwrite"}
      <div class="callout callout--warn">
        Un fichier source n'est jamais écrasé, et deux fichiers de la file visant le même nom restent refusés.
      </div>
    {:else if onExists === "number"}
      <div class="callout">
        Les doublons entre fichiers de la même file sont aussi numérotés.
      </div>
    {/if}
  </div>
</section>

<style>
  .tab {
    padding: 24px 28px;
    max-width: 520px;
  }

  .tab-header {
    margin-bottom: 20px;
    padding-bottom: 16px;
    border-bottom: 1px solid var(--color-border);
  }
  .tab-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 4px;
  }
  .tab-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    margin: 0;
  }

  .container-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin-bottom: 14px;
  }

  .container-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 16px 18px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    cursor: pointer;
    text-align: left;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .container-card:hover { border-color: var(--color-subtext2); }
  .container-card--active {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 7%, var(--color-surface));
  }

  .cc-top {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .cc-format {
    font-family: var(--font-mono), monospace;
    font-size: 20px;
    font-weight: 700;
    color: var(--color-subtext);
    line-height: 1;
    transition: color calc(0.12s * var(--motion-scale, 1));
  }
  .container-card--active .cc-format { color: var(--color-accent); }
  .cc-name {
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    flex: 1;
  }
  .cc-badge {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    letter-spacing: 0.04em;
    padding: 2px 6px;
    border-radius: var(--radius-full);
    border: 1px solid var(--color-border);
    color: var(--color-subtext2);
    background: var(--color-panel);
  }
  .cc-badge--rec {
    border-color: color-mix(in srgb, var(--color-success) 30%, var(--color-border));
    color: var(--color-success);
    background: color-mix(in srgb, var(--color-success) 8%, var(--color-panel));
  }

  .cc-features {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .cc-features li {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    padding-left: 10px;
    position: relative;
  }
  .cc-features li::before {
    content: "·";
    position: absolute;
    left: 0;
  }

  .exists-block {
    margin-top: 24px;
    padding-top: 20px;
    border-top: 1px solid var(--color-border);
  }
  .exists-title {
    font-size: var(--fs-md);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.01em;
    margin: 0 0 4px;
  }
  .exists-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    margin: 0 0 12px;
  }
  .exists-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 12px;
  }
  .exists-opt {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 12px 14px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    cursor: pointer;
    text-align: left;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .exists-opt:hover { border-color: var(--color-subtext2); }
  .exists-opt--active {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 7%, var(--color-surface));
  }
  .exists-opt--danger.exists-opt--active {
    border-color: var(--color-danger);
    background: color-mix(in srgb, var(--color-danger) 7%, var(--color-surface));
  }
  .exists-radio {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    margin-top: 2px;
    border-radius: 50%;
    border: 1.5px solid var(--color-subtext2);
    box-sizing: border-box;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .exists-opt--active .exists-radio {
    border-color: var(--color-accent);
    background: radial-gradient(circle, var(--color-accent) 0 38%, transparent 42%);
  }
  .exists-opt--danger.exists-opt--active .exists-radio {
    border-color: var(--color-danger);
    background: radial-gradient(circle, var(--color-danger) 0 38%, transparent 42%);
  }
  .exists-text { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .exists-label {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-text);
  }
  .exists-opt-desc {
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    line-height: 1.45;
  }

  .callout {
    padding: 11px 14px;
    border-radius: var(--radius-sm);
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.5;
    border: 1px solid var(--color-border);
    background: var(--color-surface);
  }
  .exists-block-note {
    margin-top: 24px;
  }
  .callout--warn {
    background: color-mix(in srgb, var(--color-warning) 5%, var(--color-surface));
    border-color: color-mix(in srgb, var(--color-warning) 25%, var(--color-border));
    color: color-mix(in srgb, var(--color-warning) 65%, var(--color-subtext));
  }
</style>