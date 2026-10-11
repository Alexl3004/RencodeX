<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import type {
    SubExtractFormat,
    SubExtractNaming,
    SubExtractPathMode,
    SubtitleTargetCodec,
  } from "$lib/stores/types";
  import { FolderOpen } from "@lucide/svelte";
  import { SegmentedControl } from "@skeletonlabs/skeleton-svelte";

  let subtitleCodecRules = $derived(encoder.subtitleCodecRules);
  let container          = $derived(encoder.container);

  // Codecs source connus, avec labels lisibles
  const KNOWN_SUB_CODECS: { id: string; label: string }[] = [
    { id: "subrip",            label: "SRT"        },
    { id: "ass",               label: "ASS"        },
    { id: "ssa",               label: "SSA"        },
    { id: "webvtt",            label: "WebVTT"     },
    { id: "mov_text",          label: "MOV_TEXT"   },
    { id: "hdmv_pgs_subtitle", label: "PGS"        },
    { id: "dvd_subtitle",      label: "DVD Sub"    },
    { id: "__default__",       label: "Autre"      },
  ];

  // Codecs cibles disponibles selon le container
  const TARGET_CODECS: { id: SubtitleTargetCodec; label: string; mkvOnly: boolean; mp4Only: boolean }[] = [
    { id: "srt",      label: "SRT",      mkvOnly: false, mp4Only: false },
    { id: "ass",      label: "ASS",      mkvOnly: true,  mp4Only: false },
    { id: "mov_text", label: "MOV_TEXT", mkvOnly: false, mp4Only: true  },
  ];

  // Codecs image-based qu'on ne peut pas convertir en texte
  const IMAGE_BASED = new Set(["hdmv_pgs_subtitle", "dvd_subtitle"]);

  let presentSrcCodecs = $derived(
    new Set(
      encoder.files
        .flatMap((f: { streams: { codec_type: string; codec_name: string }[] }) => f.streams)
        .filter((s: { codec_type: string }) => s.codec_type === "subtitle")
        .map((s: { codec_name: string }) => s.codec_name.toLowerCase()),
    ),
  );

  let displayedCodecs = $derived([
    ...KNOWN_SUB_CODECS.filter(c => c.id !== "__default__" && presentSrcCodecs.has(c.id)),
    ...KNOWN_SUB_CODECS.filter(c => c.id !== "__default__" && !presentSrcCodecs.has(c.id)),
    KNOWN_SUB_CODECS.find(c => c.id === "__default__")!,
  ]);

  function getRule(srcId: string) {
    return (
      subtitleCodecRules[srcId] ??
      subtitleCodecRules["__default__"] ??
      { action: "copy" as const, targetCodec: "srt" as SubtitleTargetCodec }
    );
  }

  function setAction(srcId: string, action: "copy" | "convert") {
    encoder.setSubtitleCodecRule(srcId, { ...getRule(srcId), action });
  }

  function setTarget(srcId: string, targetCodec: SubtitleTargetCodec) {
    encoder.setSubtitleCodecRule(srcId, { ...getRule(srcId), action: "convert", targetCodec });
  }
</script>

<section class="tab">
  <header class="tab-header">
    <h2 class="tab-title">Sous-titres</h2>
    <p class="tab-desc">
      Action par codec source — copie ou conversion. Configure aussi l'extraction des pistes intégrées.
    </p>
  </header>

  <!-- ── Table règles de codec ──────────────────────────────────────────────── -->
  <div class="section">
    <span class="section-label">Règles par codec source</span>

    <div class="table-head">
      <span class="th th--src">Source</span>
      <span class="th th--action">Action</span>
      <span class="th th--target">Cible</span>
    </div>

    <div class="table-body">
      {#each displayedCodecs as src}
        {@const rule    = getRule(src.id)}
        {@const present = src.id !== "__default__" && presentSrcCodecs.has(src.id)}
        {@const isCopy  = rule.action === "copy"}
        {@const isImage = IMAGE_BASED.has(src.id)}
        <div class="rule-row" class:rule-row--present={present}>

          <!-- Source -->
          <div class="td td--src">
            <span class="src-badge" class:src-badge--present={present}>{src.label}</span>
            {#if present}<span class="presence-dot" title="Présent dans les fichiers"></span>{/if}
            {#if isImage}<span class="image-tag" title="Codec image — conversion texte impossible">image</span>{/if}
          </div>

          <!-- Action -->
          <div class="td td--action">
            {#if isImage}
              <span class="forced-label">— copie forcée</span>
            {:else}
              <SegmentedControl
                value={rule.action}
                onValueChange={(d) => setAction(src.id, d.value as "copy" | "convert")}
                class="action-segment"
              >
                <SegmentedControl.Control>
                  <SegmentedControl.Indicator />
                  <SegmentedControl.Item value="copy">
                    <SegmentedControl.ItemText>Copier</SegmentedControl.ItemText>
                    <SegmentedControl.ItemHiddenInput />
                  </SegmentedControl.Item>
                  <SegmentedControl.Item value="convert">
                    <SegmentedControl.ItemText>Convertir</SegmentedControl.ItemText>
                    <SegmentedControl.ItemHiddenInput />
                  </SegmentedControl.Item>
                </SegmentedControl.Control>
              </SegmentedControl>
            {/if}
          </div>

          <!-- Cible -->
          <div class="td td--target">
            {#if isCopy || isImage}
              <span class="copy-label">— piste source</span>
            {:else}
              <SegmentedControl
                value={rule.targetCodec}
                onValueChange={(d) => setTarget(src.id, d.value as SubtitleTargetCodec)}
                class="target-segment"
              >
                <SegmentedControl.Control>
                  <SegmentedControl.Indicator />
                  {#each TARGET_CODECS as t}
                    {@const disabled = (t.mkvOnly && container === "mp4") || (t.mp4Only && container === "mkv")}
                    <SegmentedControl.Item
                      value={t.id}
                      disabled={disabled}
                      title={t.mkvOnly ? "MKV uniquement" : t.mp4Only ? "MP4 uniquement" : t.label}
                    >
                      <SegmentedControl.ItemText>{t.label}</SegmentedControl.ItemText>
                      <SegmentedControl.ItemHiddenInput />
                    </SegmentedControl.Item>
                  {/each}
                </SegmentedControl.Control>
              </SegmentedControl>
            {/if}
          </div>

        </div>
      {/each}
    </div>
  </div>

  <!-- ── Séparateur ─────────────────────────────────────────────────────────── -->
  <div class="divider"></div>

  <!-- ── Extraction ────────────────────────────────────────────────────────── -->
  <div class="section">
    <span class="section-label">Extraction</span>

    <!-- Bouton d'extraction -->
    <div class="field">
      <span class="field-label">Bouton dans la barre de contrôle</span>
      <button
        type="button"
        class="toggle-row {encoder.showExtractButton ? 'toggle-row--on' : ''}"
        onclick={() => encoder.setShowExtractButton(!encoder.showExtractButton)}
      >
        <span class="toggle-dot"></span>
        <span class="toggle-row-label">
          {encoder.showExtractButton ? 'Bouton « Extraire » visible' : 'Bouton « Extraire » masqué'}
        </span>
      </button>
    </div>

    <!-- Format + Nommage côte à côte -->
    <div class="field-2col">
      <div class="field">
        <span class="field-label">Format de sortie</span>
        <div class="seg-group">
          {#each [["srt", "SRT"], ["ass", "ASS"]] as [val, lbl]}
            <button
              type="button"
              class="seg-btn {encoder.subExtractFormat === val ? 'seg-btn--active' : ''}"
              onclick={() => encoder.setSubExtractFormat(val as SubExtractFormat)}
            >{lbl}</button>
          {/each}
        </div>
      </div>

      <div class="field">
        <span class="field-label">Nommage</span>
        <div class="seg-group">
          {#each [["source", "Source"], ["cleaned", "Nettoyé"]] as [val, lbl]}
            <button
              type="button"
              class="seg-btn {encoder.subExtractNaming === val ? 'seg-btn--active' : ''}"
              onclick={() => encoder.setSubExtractNaming(val as SubExtractNaming)}
            >{lbl}</button>
          {/each}
        </div>
      </div>
    </div>

    <!-- Dossier de destination -->
    <div class="field">
      <span class="field-label">Dossier de destination</span>
      <div class="dest-group">
        {#each [
          { val: "source",    label: "Dossier source"  },
          { val: "downloads", label: "Téléchargements" },
          { val: "custom",    label: "Personnalisé…"   },
        ] as opt}
          <button
            type="button"
            class="dest-btn {encoder.subExtractPathMode === opt.val ? 'dest-btn--active' : ''}"
            onclick={() => encoder.setSubExtractPathMode(opt.val as SubExtractPathMode)}
          >{opt.label}</button>
        {/each}
      </div>

      {#if encoder.subExtractPathMode === "custom"}
        <div class="path-row">
          <input
            type="text"
            value={encoder.subExtractCustomPath}
            oninput={(e) => encoder.setSubExtractCustomPath((e.target as HTMLInputElement).value)}
            placeholder="Chemin complet du dossier…"
            class="path-input"
          />
          <button
            type="button"
            class="browse-btn"
            aria-label="Parcourir"
            onclick={async () => {
              try {
                const dialog = await import("@tauri-apps/plugin-dialog");
                const selected = await dialog.open({ directory: true });
                if (selected && typeof selected === "string")
                  encoder.setSubExtractCustomPath(selected);
              } catch (e) {
                console.error("Plugin dialog non disponible", e);
              }
            }}
          >
            <FolderOpen class="w-3.5 h-3.5" />
          </button>
        </div>
      {/if}
    </div>
  </div>
</section>

<style>
  .tab {
    padding: 24px 28px;
    max-width: 600px;
    display: flex;
    flex-direction: column;
    gap: 22px;
  }

  /* ── Header ────────────────────────────────────────────────────────────────── */
  .tab-header {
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

  /* ── Section ────────────────────────────────────────────────────────────────── */
  .section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .section-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext2);
    margin-bottom: 2px;
  }

  .divider {
    border-top: 1px solid var(--color-border);
    margin: 0;
  }

  /* ── Table ────────────────────────────────────────────────────────────────── */
  .table-head {
    display: grid;
    grid-template-columns: 90px 160px 1fr;
    gap: 8px;
    padding: 0 10px 5px;
    border-bottom: 1px solid var(--color-border);
    margin-bottom: 2px;
  }
  .th {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext2);
  }

  .table-body {
    display: flex;
    flex-direction: column;
  }

  .rule-row {
    display: grid;
    grid-template-columns: 90px 160px 1fr;
    gap: 8px;
    align-items: center;
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid transparent;
    transition: background calc(0.1s * var(--motion-scale, 1)), border-color calc(0.1s * var(--motion-scale, 1));
  }
  .rule-row--present {
    background: color-mix(in srgb, var(--color-accent) 4%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 15%, transparent);
  }
  .rule-row--present:hover {
    background: color-mix(in srgb, var(--color-accent) 7%, transparent);
  }

  .td { display: flex; align-items: center; }
  .td--src { gap: 6px; flex-wrap: wrap; }

  .src-badge {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-subtext);
    padding: 2px 6px;
    border-radius: 4px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    white-space: nowrap;
  }
  .src-badge--present {
    color: var(--color-accent);
    border-color: color-mix(in srgb, var(--color-accent) 35%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 7%, var(--color-surface));
  }
  .presence-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--color-accent);
    flex-shrink: 0;
    opacity: 0.7;
  }
  .image-tag {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    color: var(--color-subtext2);
    padding: 1px 5px;
    border-radius: 3px;
    background: var(--color-surface);
    border: 1px dashed var(--color-border);
  }

  .copy-label,
  .forced-label {
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    font-style: italic;
  }

  /* ── Segment controls (mirror AudioTab) ──────────────────────────────────── */
  :global(.action-segment),
  :global(.target-segment) {
    width: fit-content;
  }
  :global(.action-segment [data-part="control"]),
  :global(.target-segment [data-part="control"]) {
    font-size: var(--fs-xs);
    padding: 2px;
    gap: 2px;
  }
  :global(.action-segment [data-part="item"]),
  :global(.target-segment [data-part="item"]) {
    padding: 0;
  }
  :global(.action-segment [data-part="item-text"]),
  :global(.target-segment [data-part="item-text"]) {
    font-size: var(--fs-xs);
    padding: 2px 8px;
    white-space: nowrap;
    opacity: 0.7;
  }
  :global(.target-segment [data-part="item-text"]) {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    padding: 2px 7px;
  }
  :global(.action-segment [data-part="indicator"]),
  :global(.target-segment [data-part="indicator"]) {
    background: transparent !important;
    border: 1px solid var(--color-accent);
    border-radius: var(--radius-sm);
  }
  :global(.action-segment [data-part="item"][data-state="checked"] [data-part="item-text"]),
  :global(.target-segment [data-part="item"][data-state="checked"] [data-part="item-text"]) {
    color: var(--color-text);
    opacity: 0.7;
  }

  /* ── Extraction section (preserves original SubtitlesTab styles) ─────────── */
  .field {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .field-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .field-2col {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }

  /* Toggle on/off */
  .toggle-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 11px 14px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    cursor: pointer;
    font-size: var(--fs-sm);
    font-weight: 500;
    color: var(--color-subtext);
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .toggle-row:hover { border-color: var(--color-subtext2); }
  .toggle-row--on {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 7%, var(--color-surface));
    color: var(--color-accent);
  }
  .toggle-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--color-border);
    flex-shrink: 0;
    transition: background calc(0.12s * var(--motion-scale, 1));
  }
  .toggle-row--on .toggle-dot { background: var(--color-accent); }
  .toggle-row-label { flex: 1; }

  /* Segments */
  .seg-group {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 5px;
  }
  .seg-btn {
    padding: 9px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-subtext);
    cursor: pointer;
    text-align: center;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn:hover { border-color: var(--color-subtext2); color: var(--color-text); }
  .seg-btn--active {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 10%, var(--color-surface));
    color: var(--color-accent);
  }

  /* Destination */
  .dest-group {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 5px;
  }
  .dest-btn {
    padding: 9px 6px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    cursor: pointer;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .dest-btn:hover { border-color: var(--color-subtext2); color: var(--color-text); }
  .dest-btn--active {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-surface));
    color: var(--color-accent);
  }

  /* Chemin personnalisé */
  .path-row {
    display: flex;
    gap: 6px;
  }
  .path-input {
    flex: 1;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    color: var(--color-text);
    outline: none;
    transition: border-color calc(0.12s * var(--motion-scale, 1));
  }
  .path-input:focus { border-color: var(--color-accent); }
  .browse-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    cursor: pointer;
    flex-shrink: 0;
    transition: border-color calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .browse-btn:hover { border-color: var(--color-subtext2); color: var(--color-text); }
</style>