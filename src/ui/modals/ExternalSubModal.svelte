<script lang="ts">
  // Fenêtre affichée juste après le choix d'un fichier .srt / .ass : on y vérifie (et corrige)
  // la langue, le titre et le décalage avant que la piste soit ajoutée au fichier. La langue
  // est devinée depuis le nom du fichier ; un aperçu des premières répliques permet de la
  // confirmer à l'œil. Rien n'est ajouté tant qu'on ne clique pas sur « Ajouter ».
  import { onMount, untrack } from "svelte";
  import { filesStore } from "$lib/stores/files/files.store.svelte";
  import { LANG_NAMES, LANG_ORDER } from "$lib/stores/naming";
  import type { AppFile } from "$lib/stores/types";
  import {
    decodeSubtitleBytes,
    defaultSubTitle,
    guessSubFile,
    previewSubtitleText,
    secondsToOffsetMs,
  } from "$lib/stores/files/externalSub";
  import { X, FilePlus2, TriangleAlert } from "@lucide/svelte";
  import { draggable } from "$lib/actions/draggable";

  let { file, subPath, onclose }: { file: AppFile; subPath: string; onclose: () => void } = $props();

  const fileName = $derived(subPath.split(/[\\/]/).pop() ?? subPath);
  const codec: "subrip" | "ass" = untrack(() => (subPath.toLowerCase().endsWith(".ass") ? "ass" : "subrip"));
  const guess = untrack(() => guessSubFile(subPath));

  // Langues assignables (sans « und »), triées comme dans le reste de l'app.
  const LANGS = Object.entries(LANG_NAMES)
    .filter(([code]) => code !== "und")
    .sort(([a], [b]) => {
      const ai = LANG_ORDER.indexOf(a), bi = LANG_ORDER.indexOf(b);
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    });

  let lang = $state(untrack(() => guess.lang ?? "fre"));
  let title = $state(untrack(() => defaultSubTitle(guess.lang ?? "fre", guess)));
  let titleTouched = $state(false);
  let offsetInput = $state("0");
  // Coche la langue du sous-titre dans les sous-titres retenus du fichier, pour qu'il soit
  // actif tout de suite (sans passer par « Changer les pistes »).
  let activate = $state(true);

  let alreadyAdded = $derived(file.external_subs?.some((s) => s.path === subPath) ?? false);

  function onLangChange() {
    // Le titre suit la langue tant qu'il n'a pas été modifié à la main.
    if (!titleTouched) title = defaultSubTitle(lang, guess);
  }

  function offsetMs(): number {
    return secondsToOffsetMs(parseFloat(offsetInput.replace(",", ".")));
  }

  // ── Aperçu du contenu (meilleur effort : ne bloque jamais l'ajout) ─────────
  let preview = $state<{ lines: string[]; utf8: boolean } | null>(null);
  let previewState = $state<"loading" | "ready" | "unavailable">("loading");

  onMount(async () => {
    try {
      const { readFile } = await import("@tauri-apps/plugin-fs");
      const bytes = await readFile(subPath);
      const { text, utf8 } = decodeSubtitleBytes(bytes);
      const lines = previewSubtitleText(text, codec);
      if (lines.length === 0) {
        previewState = "unavailable";
        return;
      }
      preview = { lines, utf8 };
      previewState = "ready";
    } catch {
      previewState = "unavailable";
    }
  });

  /** Ajoute `code` aux sous-titres retenus de CE fichier (sans toucher aux autres fichiers). */
  function activateLang(code: string) {
    const current = filesStore.fileSelSubs.get(file.path) ?? filesStore.selSubs;
    if (current.has(code)) return; // déjà actif (réglage global ou propre au fichier)
    filesStore.setFileLangSel(file.path, null, new Set([...current, code]));
  }

  function confirm() {
    if (alreadyAdded) return;
    filesStore.addExternalSub(file.path, {
      path: subPath,
      language: lang,
      title: title.trim(),
      codec,
      offset_ms: offsetMs(),
    });
    if (activate) activateLang(lang);
    onclose();
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape") onclose();
    else if (e.key === "Enter" && e.target instanceof HTMLInputElement) confirm();
  }}
/>

<!-- Backdrop -->
<div
  class="fixed inset-0 z-[9980]"
  role="presentation"
  onclick={onclose}
  oncontextmenu={(e) => {
    e.preventDefault();
    onclose();
  }}
></div>

<!-- Modal -->
<div
  class="fixed left-1/2 top-1/2 z-[9981] w-[440px] max-w-[calc(100vw-32px)] max-h-[calc(100vh-48px)]
         -translate-x-1/2 -translate-y-1/2
         rounded-[var(--radius-lg)] shadow-[0_20px_60px_rgba(0,0,0,0.5)]
         flex flex-col overflow-hidden"
  style="background: var(--color-panel); border: 1px solid var(--color-border);"
  role="dialog"
  aria-modal="true"
  aria-label="Ajouter un sous-titre — {file.filename}"
  data-surface="modal"
  use:draggable={{ handle: ".modal-drag-handle", ignoreFrom: "button, input, select, textarea" }}
>
  <!-- En-tête -->
  <div
    class="modal-drag-handle flex items-center justify-between px-3 py-1.5 shrink-0"
    style="border-bottom: 1px solid var(--color-border);"
  >
    <div class="flex items-center gap-2 min-w-0">
      <div class="w-[3px] h-4 rounded-sm shrink-0" style="background: var(--color-accent);"></div>
      <div class="flex flex-col min-w-0">
        <span class="section-label flex items-center gap-1.5">
          <FilePlus2 class="w-3.5 h-3.5 opacity-70" />
          Ajouter un sous-titre
        </span>
        <span class="host" title={file.filename}>{file.filename}</span>
      </div>
    </div>
    <button type="button" class="icon-btn" onclick={onclose} aria-label="Fermer">
      <X class="w-4 h-4" />
    </button>
  </div>

  <!-- Corps -->
  <div class="flex-1 overflow-y-auto min-h-0 px-3 py-2 flex flex-col gap-2">
    <div class="src">
      <span class="badge">{codec === "ass" ? "ASS" : "SRT"}</span>
      <span class="src-name" title={subPath}>{fileName}</span>
    </div>

    {#if alreadyAdded}
      <p class="warn">
        <TriangleAlert class="w-3.5 h-3.5 shrink-0" />
        Ce fichier est déjà ajouté à cette vidéo.
      </p>
    {/if}

    <label class="field">
      <span class="field-label">
        Langue
        {#if guess.lang}
          <span class="hint-inline">devinée d'après le nom du fichier</span>
        {:else}
          <span class="hint-inline hint-inline--warn">non détectée — à vérifier</span>
        {/if}
      </span>
      <select class="input" bind:value={lang} onchange={onLangChange}>
        {#each LANGS as [code, name]}
          <option value={code}>{name} ({code.toUpperCase()})</option>
        {/each}
      </select>
    </label>

    <div class="row">
      <label class="field field--grow">
        <span class="field-label">Titre de la piste</span>
        <input
          type="text"
          class="input"
          bind:value={title}
          oninput={() => (titleTouched = true)}
          placeholder="Sans titre"
        />
      </label>

      <label class="field" title="Décalage de synchronisation : positif = sous-titres plus tard, négatif = plus tôt">
        <span class="field-label">Décalage (s)</span>
        <input
          type="number"
          class="input input--short"
          step="0.1"
          min="-600"
          max="600"
          placeholder="0"
          bind:value={offsetInput}
        />
      </label>
    </div>

    <label class="check">
      <input type="checkbox" bind:checked={activate} />
      <span class="check-text">
        Activer la piste directement
        <span class="hint-inline">
          coche « {lang.toUpperCase()} » dans les sous-titres de ce fichier, sans passer par « Changer les pistes »
        </span>
      </span>
    </label>

    <div class="field">
      <span class="field-label">Aperçu</span>
      {#if previewState === "loading"}
        <p class="preview preview--muted">Lecture du fichier…</p>
      {:else if previewState === "ready" && preview}
        <div class="preview">
          {#each preview.lines as line}
            <div class="preview-line">{line}</div>
          {/each}
        </div>
        {#if !preview.utf8}
          <p class="warn">
            <TriangleAlert class="w-3.5 h-3.5 shrink-0" />
            Le fichier n'est pas en UTF-8 : FFmpeg lit les sous-titres en UTF-8, les accents risquent
            d'être abîmés dans la sortie.
          </p>
        {/if}
      {:else}
        <p class="preview preview--muted">Aperçu indisponible.</p>
      {/if}
    </div>
  </div>

  <!-- Pied -->
  <div
    class="flex items-center justify-end gap-2 px-3 py-1.5 shrink-0"
    style="border-top: 1px solid var(--color-border);"
  >
    <button type="button" class="btn btn-secondary" onclick={onclose}>Annuler</button>
    <button type="button" class="btn btn-primary" onclick={confirm} disabled={alreadyAdded}>Ajouter</button>
  </div>
</div>

<style>
  .icon-btn {
    width: var(--modal-close-size);
    height: var(--modal-close-size);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-xs);
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
  }
  .icon-btn:hover {
    background: var(--color-panel2);
    border-color: var(--color-border);
    color: var(--color-text);
  }
  .host {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    max-width: 380px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .src {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel2);
    min-width: 0;
  }
  .badge {
    flex-shrink: 0;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    padding: 1px 6px;
    border-radius: var(--radius-full);
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 28%, transparent);
  }
  .src-name {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .field-label {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-subtext);
  }
  .hint-inline {
    font-weight: 400;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
  }
  .hint-inline--warn {
    color: var(--color-warning, var(--color-accent));
  }
  .input {
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-sm);
    padding: 5px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
    outline: none;
  }
  .check {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    cursor: pointer;
    font-size: var(--fs-sm);
    color: var(--color-text);
  }
  .check input {
    margin-top: 2px;
    accent-color: var(--color-accent);
    cursor: pointer;
  }
  .check-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .row { display: flex; gap: 8px; align-items: flex-end; }
  .field--grow { flex: 1; min-width: 0; }
  .input--short {
    width: 84px;
    font-family: var(--font-mono), monospace;
  }
  .input:focus {
    border-color: var(--color-accent);
  }
  .preview {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel2);
    font-size: var(--fs-xs);
    color: var(--color-text);
    max-height: 110px;
    overflow-y: auto;
  }
  .preview--muted {
    font-style: italic;
    color: var(--color-subtext2);
  }
  .preview-line {
    overflow-wrap: anywhere;
  }
  .warn {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    margin: 0;
    font-size: var(--fs-xs);
    color: var(--color-warning, var(--color-accent));
  }
</style>