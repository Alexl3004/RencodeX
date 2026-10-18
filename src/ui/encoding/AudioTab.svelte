<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import type {
    AudioCodec,
    AudioCodecRules,
    AudioPreset,
  } from "$lib/stores/types";
  import { Check, ChevronDown, Info, Pencil, Plus, X } from "@lucide/svelte";

  let audioCodecRules = $derived(encoder.audioCodecRules);
  let audioBitrate = $derived(encoder.audioBitrate);
  let container = $derived(encoder.container);

  type Src = { id: string; label: string };

  const KNOWN_CODECS: Src[] = [
    { id: "aac", label: "AAC" },
    { id: "ac3", label: "AC3" },
    { id: "eac3", label: "E-AC3" },
    { id: "dts", label: "DTS" },
    { id: "truehd", label: "TrueHD" },
    { id: "flac", label: "FLAC" },
    { id: "mp3", label: "MP3" },
    { id: "opus", label: "OPUS" },
    { id: "vorbis", label: "Vorbis" },
    { id: "pcm_s16le", label: "PCM 16" },
    { id: "pcm_s24le", label: "PCM 24" },
  ];
  const DEFAULT_SRC: Src = { id: "__default__", label: "Autres codecs" };

  const TARGET_CODECS: { id: AudioCodec; label: string; mkvOnly: boolean }[] = [
    { id: "aac", label: "AAC", mkvOnly: false },
    { id: "ac3", label: "AC3", mkvOnly: false },
    { id: "opus", label: "OPUS", mkvOnly: true },
  ];

  const BITRATES: { value: number; hint: string }[] = [
    { value: 128, hint: "Standard" },
    { value: 192, hint: "Recommandé" },
    { value: 256, hint: "Haute qualité" },
    { value: 320, hint: "Maximum" },
  ];

  /* ── Codecs réellement présents dans la liste de fichiers ───────────────── */

  let presentSrcCodecs = $derived(
    new Set(
      encoder.files
        .flatMap(
          (f: { streams: { codec_type: string; codec_name: string }[] }) =>
            f.streams,
        )
        .filter((s: { codec_type: string }) => s.codec_type === "audio")
        .map((s: { codec_name: string }) => s.codec_name.toLowerCase()),
    ),
  );
  let presentList = $derived(
    KNOWN_CODECS.filter((c) => presentSrcCodecs.has(c.id)),
  );
  let otherList = $derived([
    ...KNOWN_CODECS.filter((c) => !presentSrcCodecs.has(c.id)),
    DEFAULT_SRC,
  ]);

  // Les codecs absents des fichiers sont repliés, sauf si aucun fichier n'est chargé.
  let othersOpen = $state(false);
  let showOthers = $derived(othersOpen || presentList.length === 0);

  /* ── Règles ─────────────────────────────────────────────────────────────── */

  function getRule(srcId: string) {
    return (
      audioCodecRules[srcId] ??
      audioCodecRules["__default__"] ?? {
        action: "reencode" as const,
        targetCodec: "aac" as AudioCodec,
      }
    );
  }
  const setAction = (srcId: string, action: "copy" | "reencode") =>
    encoder.setAudioCodecRule(srcId, { ...getRule(srcId), action });
  const setTarget = (srcId: string, targetCodec: AudioCodec) =>
    encoder.setAudioCodecRule(srcId, {
      ...getRule(srcId),
      action: "reencode",
      targetCodec,
    });

  // Résumé : porte sur les codecs présents (ou sur tous si aucun fichier n'est chargé).
  let summarySrcs = $derived(
    presentList.length > 0 ? presentList : [...KNOWN_CODECS, DEFAULT_SRC],
  );
  let copyCount = $derived(
    summarySrcs.filter((s) => getRule(s.id).action === "copy").length,
  );
  let reencodeCount = $derived(summarySrcs.length - copyCount);
  let anyReencode = $derived(
    [...KNOWN_CODECS, DEFAULT_SRC].some(
      (s) => getRule(s.id).action === "reencode",
    ),
  );

  /* ── Préréglages audio ──────────────────────────────────────────────────── */

  let allAudioPresets = $derived(encoder.allAudioPresets());

  function rulesMatch(a: AudioCodecRules, b: AudioCodecRules): boolean {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    return keysA.every(
      (k) =>
        b[k] &&
        a[k].action === b[k].action &&
        a[k].targetCodec === b[k].targetCodec,
    );
  }
  let activeAudioPresetId = $derived(
    allAudioPresets.find((p: AudioPreset) =>
      rulesMatch(p.rules, audioCodecRules),
    )?.id ?? null,
  );

  let showSaveInput = $state(false);
  let newPresetLabel = $state("");
  let editingId = $state<string | null>(null);
  let editingLabel = $state("");

  function confirmSave() {
    const label = newPresetLabel.trim();
    if (label) encoder.saveAudioPreset(label);
    showSaveInput = false;
    newPresetLabel = "";
  }
  function confirmRename() {
    if (editingId && editingLabel.trim())
      encoder.renameAudioPreset(editingId, editingLabel.trim());
    editingId = null;
    editingLabel = "";
  }
</script>

{#snippet ruleRow(src: Src, present: boolean)}
  {@const rule = getRule(src.id)}
  {@const isCopy = rule.action === "copy"}
  <div class="row" role="group" aria-label="Règle pour {src.label}">
    <div class="src">
      <span class="badge" class:badge--present={present}>{src.label}</span>
      {#if present}<span class="dot" title="Présent dans vos fichiers"
        ></span>{/if}
    </div>

    <div class="seg" role="radiogroup" aria-label="Action pour {src.label}">
      <button
        type="button"
        role="radio"
        aria-checked={isCopy}
        class="seg-btn"
        class:seg-btn--on={isCopy}
        onclick={() => setAction(src.id, "copy")}>Copier</button
      >
      <button
        type="button"
        role="radio"
        aria-checked={!isCopy}
        class="seg-btn"
        class:seg-btn--on={!isCopy}
        onclick={() => setAction(src.id, "reencode")}>Réencoder</button
      >
    </div>

    <div class="target">
      {#if isCopy}
        <span class="muted">Piste conservée telle quelle</span>
      {:else}
        <span class="arrow" aria-hidden="true">→</span>
        <div
          class="pills"
          role="radiogroup"
          aria-label="Codec cible pour {src.label}"
        >
          {#each TARGET_CODECS as t (t.id)}
            {@const blocked = t.mkvOnly && container === "mp4"}
            <button
              type="button"
              role="radio"
              aria-checked={rule.targetCodec === t.id}
              disabled={blocked}
              class="pill"
              class:pill--on={rule.targetCodec === t.id}
              title={blocked ? "MKV uniquement" : t.label}
              onclick={() => setTarget(src.id, t.id)}>{t.label}</button
            >
          {/each}
        </div>
      {/if}
    </div>
  </div>
{/snippet}

<section class="tab">
  <header class="head">
    <h2 class="title">Audio</h2>
    <p class="desc">
      Pour chaque codec source : conserver la piste telle quelle, ou la
      réencoder.
    </p>
  </header>

  <!-- ── Profils rapides ───────────────────────────────────────────────────── -->
  <div class="block">
    <div class="block-head">
      <h3 class="block-title">Profils</h3>
      {#if !showSaveInput}
        <button
          type="button"
          class="link"
          onclick={() => {
            newPresetLabel = "";
            showSaveInput = true;
          }}
        >
          <Plus size={12} /> Enregistrer les réglages actuels
        </button>
      {/if}
    </div>

    <div class="chips">
      {#each allAudioPresets as p (p.id)}
        {#if editingId === p.id}
          <input
            class="inline-input"
            bind:value={editingLabel}
            aria-label="Nouveau nom"
            onkeydown={(e) => {
              if (e.key === "Enter") confirmRename();
              if (e.key === "Escape") editingId = null;
            }}
            onblur={confirmRename}
          />
        {:else}
          <span class="chip-wrap">
            <button
              type="button"
              class="chip"
              class:chip--on={activeAudioPresetId === p.id}
              aria-pressed={activeAudioPresetId === p.id}
              title={p.builtin ? "Profil intégré" : "Profil personnalisé"}
              onclick={() => encoder.applyAudioPreset(p.id)}
            >
              {#if activeAudioPresetId === p.id}<Check size={12} />{/if}
              {p.label}
            </button>
            {#if !p.builtin}
              <button
                type="button"
                class="chip-act"
                aria-label="Renommer {p.label}"
                title="Renommer"
                onclick={() => {
                  editingId = p.id;
                  editingLabel = p.label;
                }}><Pencil size={11} /></button
              >
              <button
                type="button"
                class="chip-act chip-act--del"
                aria-label="Supprimer {p.label}"
                title="Supprimer"
                onclick={() => encoder.deleteAudioPreset(p.id)}
                ><X size={11} /></button
              >
            {/if}
          </span>
        {/if}
      {/each}
      {#if activeAudioPresetId === null}
        <span class="badge-custom">Personnalisé</span>
      {/if}
    </div>

    {#if showSaveInput}
      <div class="save">
        <input
          class="inline-input"
          placeholder="Nom du profil…"
          bind:value={newPresetLabel}
          aria-label="Nom du profil"
          onkeydown={(e) => {
            if (e.key === "Enter") confirmSave();
            if (e.key === "Escape") {
              showSaveInput = false;
              newPresetLabel = "";
            }
          }}
        />
        <button type="button" class="btn btn--accent" onclick={confirmSave}
          >Enregistrer</button
        >
        <button
          type="button"
          class="btn"
          onclick={() => {
            showSaveInput = false;
            newPresetLabel = "";
          }}>Annuler</button
        >
      </div>
    {/if}
  </div>

  <!-- ── Règles par codec ──────────────────────────────────────────────────── -->
  <div class="block">
    <div class="block-head">
      <h3 class="block-title">Règles par codec source</h3>
      <span class="summary" aria-live="polite">
        {copyCount} conservé{copyCount > 1 ? "s" : ""} · {reencodeCount} réencodé{reencodeCount >
        1
          ? "s"
          : ""}
      </span>
    </div>

    {#if presentList.length > 0}
      <p class="group-label">Présents dans vos fichiers</p>
      <div class="rows">
        {#each presentList as src (src.id)}{@render ruleRow(src, true)}{/each}
      </div>
    {/if}

    {#if presentList.length > 0}
      <button
        type="button"
        class="fold"
        aria-expanded={showOthers}
        onclick={() => (othersOpen = !othersOpen)}
      >
        <ChevronDown size={13} class={showOthers ? "" : "chev--closed"} />
        Autres codecs ({otherList.length})
      </button>
    {:else}
      <p class="group-label">Tous les codecs</p>
    {/if}

    {#if showOthers}
      <div class="rows">
        {#each otherList as src (src.id)}{@render ruleRow(src, false)}{/each}
      </div>
    {/if}
  </div>

  <!-- ── Débit ─────────────────────────────────────────────────────────────── -->
  <div class="block" class:block--off={!anyReencode}>
    <div class="block-head">
      <h3 class="block-title">Débit de réencodage</h3>
      <span class="summary">{audioBitrate} kbps</span>
    </div>
    <div class="bitrates" role="radiogroup" aria-label="Débit audio">
      {#each BITRATES as b (b.value)}
        <button
          type="button"
          role="radio"
          aria-checked={audioBitrate === b.value}
          class="bitrate"
          class:bitrate--on={audioBitrate === b.value}
          onclick={() => encoder.setAudioBitrate(b.value)}
        >
          <span class="bitrate-val">{b.value}<small>kbps</small></span>
          <span class="bitrate-hint">{b.hint}</span>
        </button>
      {/each}
    </div>
    <p class="note">
      <Info size={12} aria-hidden="true" />
      {anyReencode
        ? "Appliqué uniquement aux pistes réencodées."
        : "Aucune règle ne réencode : ce réglage n'a pas d'effet."}
    </p>
  </div>
</section>

<style>
  .tab {
    padding: 24px 28px;
    max-width: 660px;
    display: flex;
    flex-direction: column;
    gap: 22px;
  }

  .head {
    padding-bottom: 14px;
    border-bottom: 1px solid var(--color-border);
  }
  .title {
    margin: 0 0 4px;
    font-size: var(--fs-lg);
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--color-text);
  }
  .desc {
    margin: 0;
    font-size: var(--fs-sm);
    color: var(--color-subtext);
  }

  .block {
    display: flex;
    flex-direction: column;
    gap: 10px;
    transition: opacity calc(0.12s * var(--motion-scale, 1));
  }
  .block--off {
    opacity: 0.6;
  }
  .block-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 4px 12px;
  }
  .block-title {
    margin: 0;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-subtext);
  }
  .summary {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
  }
  .group-label {
    margin: 2px 0 -2px;
    font-size: var(--fs-2xs);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-subtext2);
  }

  .link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0;
    border: none;
    background: transparent;
    cursor: pointer;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .link:hover {
    color: var(--color-accent);
  }

  /* Profils */
  .chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .chip-wrap {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 11px;
    cursor: pointer;
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-subtext);
    border: 1px solid var(--color-border);
    border-radius: var(--r-ctl);
    background: var(--color-surface);
    transition:
      border-color calc(0.12s * var(--motion-scale, 1)),
      color calc(0.12s * var(--motion-scale, 1)),
      background calc(0.12s * var(--motion-scale, 1));
  }
  .chip:hover {
    border-color: var(--color-subtext2);
    color: var(--color-text);
  }
  .chip--on {
    color: var(--color-accent);
    border-color: color-mix(
      in srgb,
      var(--color-accent) 55%,
      var(--color-border)
    );
    background: color-mix(
      in srgb,
      var(--color-accent) 10%,
      var(--color-surface)
    );
  }
  .chip-act {
    display: inline-flex;
    padding: 4px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-subtext2);
    cursor: pointer;
  }
  .chip-act:hover {
    color: var(--color-text);
    background: var(--color-surface);
  }
  .chip-act--del:hover {
    color: var(--color-danger);
  }
  .badge-custom {
    padding: 2px 8px;
    font-size: var(--fs-2xs);
    border-radius: var(--r-ctl);
    color: var(--color-subtext);
    border: 1px dashed var(--color-border);
  }
  .save {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }
  .inline-input {
    padding: 4px 9px;
    min-width: 150px;
    font-size: var(--fs-xs);
    color: var(--color-text);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    outline: none;
  }
  .inline-input:focus {
    border-color: var(--color-accent);
  }
  .btn {
    padding: 4px 10px;
    font-size: var(--fs-xs);
    font-weight: 500;
    cursor: pointer;
    color: var(--color-subtext);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
  }
  .btn:hover {
    color: var(--color-text);
    border-color: var(--color-subtext2);
  }
  .btn--accent {
    color: var(--color-accent);
    border-color: color-mix(
      in srgb,
      var(--color-accent) 45%,
      var(--color-border)
    );
  }

  /* Règles */
  .rows {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    overflow: hidden;
  }
  .row {
    display: grid;
    grid-template-columns: 96px auto 1fr;
    align-items: center;
    gap: 8px 14px;
    padding: 8px 12px;
  }
  .row + .row {
    border-top: 1px solid var(--color-border);
  }
  .src {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .badge {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-subtext);
  }
  .badge--present {
    color: var(--color-text);
  }
  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--color-accent);
    flex-shrink: 0;
  }

  .seg {
    display: inline-flex;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    overflow: hidden;
    background: var(--color-panel);
  }
  .seg-btn {
    padding: 3px 10px;
    border: none;
    background: transparent;
    color: var(--color-subtext);
    font-size: var(--fs-xs);
    font-weight: 500;
    cursor: pointer;
    transition:
      background calc(0.12s * var(--motion-scale, 1)),
      color calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn + .seg-btn {
    border-left: 1px solid var(--color-border);
  }
  .seg-btn:hover:not(.seg-btn--on) {
    color: var(--color-text);
    background: color-mix(in srgb, var(--color-text) 5%, transparent);
  }
  .seg-btn--on {
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, var(--color-panel));
  }

  .target {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .arrow {
    color: var(--color-subtext2);
  }
  .muted {
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }
  .pills {
    display: inline-flex;
    gap: 4px;
    flex-wrap: wrap;
  }
  .pill {
    padding: 2px 9px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    cursor: pointer;
    color: var(--color-subtext);
    border: 1px solid var(--color-border);
    border-radius: var(--r-ctl);
    background: transparent;
  }
  .pill:hover:not(:disabled):not(.pill--on) {
    border-color: var(--color-subtext2);
    color: var(--color-text);
  }
  .pill--on {
    color: var(--color-accent);
    border-color: color-mix(
      in srgb,
      var(--color-accent) 55%,
      var(--color-border)
    );
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
  }
  .pill:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .fold {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    align-self: flex-start;
    padding: 0;
    border: none;
    background: transparent;
    cursor: pointer;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .fold:hover {
    color: var(--color-text);
  }
  .fold :global(.chev--closed) {
    transform: rotate(-90deg);
  }

  /* Débit */
  .bitrates {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
  }
  .bitrate {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 8px 10px;
    cursor: pointer;
    text-align: left;
    color: var(--color-subtext);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
  }
  .bitrate:hover:not(.bitrate--on) {
    border-color: var(--color-subtext2);
    color: var(--color-text);
  }
  .bitrate--on {
    color: var(--color-accent);
    border-color: color-mix(
      in srgb,
      var(--color-accent) 55%,
      var(--color-border)
    );
    background: color-mix(
      in srgb,
      var(--color-accent) 8%,
      var(--color-surface)
    );
  }
  .bitrate-val {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    font-weight: 600;
  }
  .bitrate-val small {
    margin-left: 3px;
    font-size: var(--fs-2xs);
    font-weight: 400;
    opacity: 0.7;
  }
  .bitrate-hint {
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
  }
  .note {
    display: flex;
    align-items: center;
    gap: 5px;
    margin: 0;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }

  :is(
      .seg-btn,
      .pill,
      .chip,
      .chip-act,
      .bitrate,
      .fold,
      .link,
      .btn
    ):focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
  }

  @media (max-width: 560px) {
    .row {
      grid-template-columns: 1fr auto;
    }
    .target {
      grid-column: 1 / -1;
    }
    .bitrates {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
