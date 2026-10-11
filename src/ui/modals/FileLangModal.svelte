<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { LANG_ORDER, LANG_NAMES, langName } from "$lib/stores/naming";
  import type { AppFile, StreamInfo } from "$lib/stores/types";
  import { untrack } from "svelte";
  import {
    X,
    Headphones,
    MessageSquare,
    RotateCcw,
    CircleCheck,
    Languages,
  } from "@lucide/svelte";
  import { draggable } from "$lib/actions/draggable";

  let { file, onclose }: { file: AppFile; onclose: () => void } = $props();

  // untrack() : on veut intentionnellement la valeur initiale de file au montage,
  // pas une dérivation réactive (la modal est recréée si le fichier change).
  let selAudio = $state<Set<string>>(
    untrack(() =>
      encoder.fileSelAudio.get(file.path)
        ? new Set(encoder.fileSelAudio.get(file.path))
        : new Set(
            [...encoder.selAudio].filter((l) => file.audio_langs.includes(l)),
          ),
    ),
  );
  let selSubs = $state<Set<string>>(
    untrack(() =>
      encoder.fileSelSubs.get(file.path)
        ? new Set(encoder.fileSelSubs.get(file.path))
        : new Set(
            [...encoder.selSubs].filter((l) => file.sub_langs.includes(l)),
          ),
    ),
  );

  // ─── Pistes à langue indéfinie ──────────────────────────────────────────────
  // On récupère les streams audio/sous-titres dont la langue est "und",
  // et on permet à l'utilisateur de leur assigner une vraie langue (override).
  let undAudioStreams = $derived(
    file.streams.filter(
      (s: StreamInfo) => s.codec_type === "audio" && s.language === "und",
    ),
  );
  let undSubStreams = $derived(
    file.streams.filter(
      (s: StreamInfo) => s.codec_type === "subtitle" && s.language === "und",
    ),
  );

  // Map locale stream_index → langue assignée manuellement
  // On initialise depuis les overrides déjà enregistrés dans le store.
  let audioLangOverrides = $state<Record<number, string>>(
    untrack(() => {
      const existing = encoder.audioOverrides[file.path] ?? {};
      const init: Record<number, string> = {};
      for (const s of file.streams.filter(
        (s: StreamInfo) => s.codec_type === "audio" && s.language === "und",
      )) {
        if (existing[s.index]) init[s.index] = existing[s.index];
      }
      return init;
    }),
  );
  let subLangOverrides = $state<Record<number, string>>(
    untrack(() => {
      const existing = encoder.subOverrides[file.path] ?? {};
      const init: Record<number, string> = {};
      for (const s of file.streams.filter(
        (s: StreamInfo) => s.codec_type === "subtitle" && s.language === "und",
      )) {
        if (existing[s.index]) init[s.index] = existing[s.index];
      }
      return init;
    }),
  );

  // Toutes les langues connues pour le sélecteur (sans "und")
  const ASSIGNABLE_LANGS = Object.entries(LANG_NAMES)
    .filter(([code]) => code !== "und")
    .sort(([a], [b]) => {
      const ai = LANG_ORDER.indexOf(a);
      const bi = LANG_ORDER.indexOf(b);
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    });

  function setAudioStreamLang(streamIndex: number, lang: string) {
    audioLangOverrides = { ...audioLangOverrides, [streamIndex]: lang };
    // Activer automatiquement la langue sélectionnée dans selAudio
    if (lang && lang !== "und") {
      selAudio = new Set([...selAudio, lang]);
    }
  }

  function setSubStreamLang(streamIndex: number, lang: string) {
    subLangOverrides = { ...subLangOverrides, [streamIndex]: lang };
    if (lang && lang !== "und") {
      selSubs = new Set([...selSubs, lang]);
    }
  }

  let hasOverride = $derived(
    encoder.fileSelAudio.has(file.path) ||
      encoder.fileSelSubs.has(file.path) ||
      Object.keys(audioLangOverrides).length > 0 ||
      Object.keys(subLangOverrides).length > 0,
  );

  let sortedAudio = $derived(
    [...file.audio_langs].sort((a, b) => {
      const ai = LANG_ORDER.indexOf(a),
        bi = LANG_ORDER.indexOf(b);
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    }),
  );
  let sortedSubs = $derived(
    [...file.sub_langs].sort((a, b) => {
      const ai = LANG_ORDER.indexOf(a),
        bi = LANG_ORDER.indexOf(b);
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    }),
  );

  function toggleAudio(lang: string) {
    const s = new Set(selAudio);
    s.has(lang) ? s.delete(lang) : s.add(lang);
    selAudio = s;
  }
  function toggleSub(lang: string) {
    const s = new Set(selSubs);
    s.has(lang) ? s.delete(lang) : s.add(lang);
    selSubs = s;
  }

  function apply() {
    // Appliquer les overrides de langue par stream dans le store global
    for (const [idx, lang] of Object.entries(audioLangOverrides)) {
      encoder.setAudioOverride(file.path, Number(idx), lang);
    }
    for (const [idx, lang] of Object.entries(subLangOverrides)) {
      encoder.setSubOverride(file.path, Number(idx), lang);
    }
    encoder.setFileLangSel(file.path, selAudio, selSubs);
    onclose();
  }

  function reset() {
    encoder.clearFileLangSel(file.path);
    audioLangOverrides = {};
    subLangOverrides = {};
    selAudio = new Set(
      [...encoder.selAudio].filter((l) => file.audio_langs.includes(l)),
    );
    selSubs = new Set(
      [...encoder.selSubs].filter((l) => file.sub_langs.includes(l)),
    );
  }

  // Libellé affiché pour une piste und : titre original si dispo, sinon "Piste N — CODEC"
  function undTrackLabel(stream: StreamInfo, allUnd: StreamInfo[]): string {
    if (stream.title) return stream.title;
    const pos = allUnd.findIndex((s) => s.index === stream.index) + 1;
    return `Piste ${pos} — ${stream.codec_name.toUpperCase()}`;
  }
</script>

<!-- Backdrop -->
<div
  class="fixed inset-0 z-[9980] bg-black/40"
  role="presentation"
  onclick={onclose}
></div>

<!-- Modal -->
<div
  class="fixed left-1/2 top-1/2 z-[9981] w-[400px] max-w-[calc(100vw-32px)]
         -translate-x-1/2 -translate-y-1/2
         rounded-[var(--radius-lg)] shadow-[0_20px_60px_rgba(0,0,0,0.5)]
         flex flex-col overflow-hidden"
  style="background: var(--color-panel); border: 1px solid var(--color-border);"
  role="dialog"
  aria-modal="true"
  aria-label="Sélection des pistes — {file.filename}"
  data-surface="modal"
  use:draggable={{
    handle: ".modal-drag-handle",
    ignoreFrom: "button",
    resizable: { minWidth: 340, minHeight: 280 },
  }}
>
  <!-- En-tête -->
  <div
    class="modal-drag-handle flex items-center justify-between px-4 py-2.5 shrink-0"
    style="border-bottom: 1px solid var(--color-border);"
  >
    <div class="flex items-center gap-2 min-w-0">
      <div
        class="w-[3px] h-4 rounded-sm shrink-0"
        style="background: var(--color-accent);"
      ></div>
      <div class="flex flex-col min-w-0">
        <span class="section-label">Pistes &amp; sous-titres</span>
        <span
          class="font-mono text-[length:var(--fs-xs)] truncate max-w-[260px]"
          style="color: var(--color-subtext);"
          title={file.filename}>{file.filename}</span
        >
      </div>
      {#if hasOverride}
        <span
          class="font-mono text-[length:var(--fs-2xs)] px-1.5 py-0.5 rounded-[var(--radius-sm)] shrink-0"
          style="background: color-mix(in srgb, var(--color-accent) 12%, transparent);
                 color: var(--color-accent); border: 1px solid color-mix(in srgb, var(--color-accent) 25%, var(--color-border));"
          >override</span
        >
      {/if}
    </div>
    <div class="flex items-center gap-1 shrink-0">
      {#if hasOverride}
        <button
          class="icon-btn"
          onclick={reset}
          title="Réinitialiser aux paramètres globaux"
          aria-label="Réinitialiser"
        >
          <RotateCcw class="w-3.5 h-3.5" />
        </button>
      {/if}
      <button class="icon-btn" onclick={onclose} aria-label="Fermer">
        <X class="w-4 h-4" />
      </button>
    </div>
  </div>

  <!-- Corps (scrollable pour supporter le redimensionnement vertical) -->
  <div class="flex-1 overflow-y-auto min-h-0 flex flex-col">
  <div class="px-4 py-3 flex flex-col gap-4">
    <!-- Pistes audio -->
    <section class="flex flex-col gap-2">
      <span class="flex items-center gap-1.5 section-label">
        <Headphones class="w-3.5 h-3.5 opacity-70" />
        Pistes audio
      </span>

      {#if sortedAudio.length === 0}
        <p
          class="font-mono text-[length:var(--fs-xs)] italic"
          style="color: var(--color-subtext2);"
        >
          Aucune piste audio détectée
        </p>
      {:else}
        <div class="flex flex-wrap gap-1.5">
          {#each sortedAudio as lang}
            {@const active = selAudio.has(lang)}
            <button
              type="button"
              class="lang-btn {active ? 'lang-btn--active' : ''}"
              onclick={() => toggleAudio(lang)}
              aria-pressed={active}
            >
              {#if active}<CircleCheck class="w-3 h-3 shrink-0" />{/if}
              <span class="text-[length:var(--fs-2xs)] " style="opacity:.7"
                >{lang.toUpperCase()}</span
              >
              <span class="font-mono text-[length:var(--fs-xs)]">{langName(lang)}</span>
            </button>
          {/each}
        </div>
      {/if}
    </section>

    <div
      class="h-px"
      style="background: var(--color-border); opacity: .5;"
    ></div>

    <!-- Sous-titres -->
    <section class="flex flex-col gap-2">
      <span class="flex items-center gap-1.5 section-label">
        <MessageSquare class="w-3.5 h-3.5 opacity-70" />
        Sous-titres
      </span>

      {#if sortedSubs.length === 0}
        <p
          class="font-mono text-[length:var(--fs-xs)] italic"
          style="color: var(--color-subtext2);"
        >
          Aucun sous-titre détecté
        </p>
      {:else}
        <div class="flex flex-wrap gap-1.5">
          {#each sortedSubs as lang}
            {@const active = selSubs.has(lang)}
            <button
              type="button"
              class="lang-btn {active ? 'lang-btn--active' : ''}"
              onclick={() => toggleSub(lang)}
              aria-pressed={active}
            >
              {#if active}<CircleCheck class="w-3 h-3 shrink-0" />{/if}
              <span class="text-[length:var(--fs-2xs)] " style="opacity:.7"
                >{lang.toUpperCase()}</span
              >
              <span class="font-mono text-[length:var(--fs-xs)]">{langName(lang)}</span>
            </button>
          {/each}
        </div>
      {/if}
    </section>
  </div>

  <!-- Pistes à langue indéfinie -->
  {#if undAudioStreams.length > 0 || undSubStreams.length > 0}
    <div
      class="h-px"
      style="background: var(--color-border); opacity: .5;"
    ></div>

    <section class="flex flex-col gap-3">
      <span class="flex items-center gap-1.5 section-label">
        <Languages class="w-3.5 h-3.5 opacity-70" />
        Pistes sans langue définie
      </span>
      <p class="und-hint">
        Ces pistes n'ont pas de langue dans les métadonnées. Assignez-leur une langue pour les inclure à l'encodage.
      </p>

      {#if undAudioStreams.length > 0}
        <div class="und-group">
          <span class="und-group-label">
            <Headphones class="w-3 h-3 opacity-60" /> Audio
          </span>
          {#each undAudioStreams as stream}
            {@const assigned = audioLangOverrides[stream.index]}
            <div class="und-row">
              <span class="und-track-name">
                {undTrackLabel(stream, undAudioStreams)}
              </span>
              <select
                class="und-select {assigned ? 'und-select--assigned' : ''}"
                value={assigned ?? ""}
                onchange={(e) => setAudioStreamLang(stream.index, (e.target as HTMLSelectElement).value)}
              >
                <option value="">— non assignée</option>
                {#each ASSIGNABLE_LANGS as [code, name]}
                  <option value={code}>{name} ({code.toUpperCase()})</option>
                {/each}
              </select>
              {#if assigned}
                <span class="und-assigned-badge">{assigned.toUpperCase()}</span>
              {/if}
            </div>
          {/each}
        </div>
      {/if}

      {#if undSubStreams.length > 0}
        <div class="und-group">
          <span class="und-group-label">
            <MessageSquare class="w-3 h-3 opacity-60" /> Sous-titres
          </span>
          {#each undSubStreams as stream}
            {@const assigned = subLangOverrides[stream.index]}
            <div class="und-row">
              <span class="und-track-name">
                {undTrackLabel(stream, undSubStreams)}
              </span>
              <select
                class="und-select {assigned ? 'und-select--assigned' : ''}"
                value={assigned ?? ""}
                onchange={(e) => setSubStreamLang(stream.index, (e.target as HTMLSelectElement).value)}
              >
                <option value="">— non assignée</option>
                {#each ASSIGNABLE_LANGS as [code, name]}
                  <option value={code}>{name} ({code.toUpperCase()})</option>
                {/each}
              </select>
              {#if assigned}
                <span class="und-assigned-badge">{assigned.toUpperCase()}</span>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </section>
  {/if}
  </div>

  <!-- Pied -->
  <div
    class="flex items-center justify-end gap-2 px-4 py-2.5 shrink-0"
    style="border-top: 1px solid var(--color-border);"
  >
    <button type="button" class="btn btn-secondary" onclick={onclose}
      >Annuler</button
    >
    <button type="button" class="btn btn-primary" onclick={apply}
      >Appliquer</button
    >
  </div>
</div>

<style>
  .icon-btn {
    width: 26px;
    height: 26px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-xs);
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition:
      background calc(0.1s * var(--motion-scale, 1)),
      color calc(0.1s * var(--motion-scale, 1)),
      border-color calc(0.1s * var(--motion-scale, 1));
  }
  .icon-btn:hover {
    background: var(--color-panel2);
    border-color: var(--color-border);
    color: var(--color-text);
  }

  .lang-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    border-radius: var(--radius-full);
    border: 1px solid var(--color-border);
    background: var(--color-panel2);
    color: var(--color-subtext);
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-sm);
    cursor: pointer;
    transition:
      background calc(0.1s * var(--motion-scale, 1)),
      border-color calc(0.12s * var(--motion-scale, 1)),
      color calc(0.1s * var(--motion-scale, 1));
    user-select: none;
  }
  .lang-btn:hover {
    background: var(--color-muted);
    border-color: var(--color-subtext2);
    color: var(--color-text);
  }
  .lang-btn--active {
    background: color-mix(in srgb, var(--color-accent) 15%, transparent);
    border-color: color-mix(
      in srgb,
      var(--color-accent) 30%,
      var(--color-border)
    );
    color: var(--color-accent);
    font-weight: 500;
  }
  .lang-btn--active:hover {
    background: color-mix(in srgb, var(--color-accent) 22%, transparent);
    border-color: color-mix(
      in srgb,
      var(--color-accent) 45%,
      var(--color-border)
    );
    color: var(--color-accent);
  }

  /* ── Pistes und ─────────────────────────────────────────────────────────── */
  .und-hint {
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    margin: 0;
    line-height: 1.5;
    font-style: italic;
  }

  .und-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .und-group-label {
    display: flex;
    align-items: center;
    gap: 5px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext2);
  }

  .und-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel2);
  }

  .und-track-name {
    flex-shrink: 0;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 80px;
  }

  .und-select {
    flex: 1;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    outline: none;
    cursor: pointer;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
    appearance: auto;
  }

  .und-select:focus,
  .und-select:hover {
    border-color: var(--color-subtext2);
    color: var(--color-text);
  }

  .und-select--assigned {
    border-color: color-mix(in srgb, var(--color-accent) 40%, var(--color-border));
    color: var(--color-text);
    background: color-mix(in srgb, var(--color-accent) 5%, var(--color-surface));
  }

  .und-assigned-badge {
    flex-shrink: 0;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 15%, transparent);
    color: var(--color-accent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 30%, transparent);
  }
</style>