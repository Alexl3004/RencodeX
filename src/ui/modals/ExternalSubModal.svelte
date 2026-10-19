<script lang="ts">
  import { Button, Badge, Field, Modal } from "$components/base";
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
  import { FilePlus2, TriangleAlert } from "@lucide/svelte";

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
    if (e.key === "Enter" && e.target instanceof HTMLInputElement) confirm();
  }}
/>

<Modal title="Ajouter un sous-titre" subtitle={file.filename} icon={FilePlus2} {onclose}>
  <div class="src">
    <Badge tone="on" class="shrink-0">{codec === "ass" ? "ASS" : "SRT"}</Badge>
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
      <Field
        bind:value={title}
        oninput={() => (titleTouched = true)}
        placeholder="Sans titre"
      />
    </label>

    <label class="field" title="Décalage de synchronisation : positif = sous-titres plus tard, négatif = plus tôt">
      <span class="field-label">Décalage (s)</span>
      <Field mono class="w-20"
        type="number"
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

  {#snippet footer()}
    <div class="ml-auto flex items-center gap-2">
      <Button variant="secondary" onclick={onclose}>Annuler</Button>
      <Button variant="primary" onclick={confirm} disabled={alreadyAdded}>Ajouter</Button>
    </div>
  {/snippet}
</Modal>

<style>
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