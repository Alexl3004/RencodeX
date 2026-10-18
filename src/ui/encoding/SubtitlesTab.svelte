<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import type { SubExtractFormat, SubExtractNaming, SubExtractPathMode, SubtitleTargetCodec } from "$lib/stores/types";
  import { ChevronDown, FolderOpen, Info } from "@lucide/svelte";

  let subtitleCodecRules = $derived(encoder.subtitleCodecRules);
  let container          = $derived(encoder.container);

  type Src = { id: string; label: string };

  const KNOWN_SUB_CODECS: Src[] = [
    { id: "subrip",            label: "SRT"      },
    { id: "ass",               label: "ASS"      },
    { id: "ssa",               label: "SSA"      },
    { id: "webvtt",            label: "WebVTT"   },
    { id: "mov_text",          label: "MOV_TEXT" },
    { id: "hdmv_pgs_subtitle", label: "PGS"      },
    { id: "dvd_subtitle",      label: "DVD Sub"  },
  ];
  const DEFAULT_SRC: Src = { id: "__default__", label: "Autres codecs" };

  const TARGET_CODECS: { id: SubtitleTargetCodec; label: string; mkvOnly: boolean; mp4Only: boolean }[] = [
    { id: "srt",      label: "SRT",      mkvOnly: false, mp4Only: false },
    { id: "ass",      label: "ASS",      mkvOnly: true,  mp4Only: false },
    { id: "mov_text", label: "MOV_TEXT", mkvOnly: false, mp4Only: true  },
  ];

  // Codecs image : impossibles à convertir en texte, donc toujours copiés.
  const IMAGE_BASED = new Set(["hdmv_pgs_subtitle", "dvd_subtitle"]);

  /* ── Codecs présents dans la liste de fichiers ──────────────────────────── */

  let presentSrcCodecs = $derived(
    new Set(
      encoder.files
        .flatMap((f: { streams: { codec_type: string; codec_name: string }[] }) => f.streams)
        .filter((s: { codec_type: string }) => s.codec_type === "subtitle")
        .map((s: { codec_name: string }) => s.codec_name.toLowerCase()),
    ),
  );
  let presentList = $derived(KNOWN_SUB_CODECS.filter((c) => presentSrcCodecs.has(c.id)));
  let otherList   = $derived([...KNOWN_SUB_CODECS.filter((c) => !presentSrcCodecs.has(c.id)), DEFAULT_SRC]);

  let othersOpen = $state(false);
  let showOthers = $derived(othersOpen || presentList.length === 0);

  /* ── Règles ─────────────────────────────────────────────────────────────── */

  function getRule(srcId: string) {
    return (
      subtitleCodecRules[srcId] ??
      subtitleCodecRules["__default__"] ??
      { action: "copy" as const, targetCodec: "srt" as SubtitleTargetCodec }
    );
  }
  const setAction = (srcId: string, action: "copy" | "convert") =>
    encoder.setSubtitleCodecRule(srcId, { ...getRule(srcId), action });
  const setTarget = (srcId: string, targetCodec: SubtitleTargetCodec) =>
    encoder.setSubtitleCodecRule(srcId, { ...getRule(srcId), action: "convert", targetCodec });

  const targetBlocked = (t: (typeof TARGET_CODECS)[number]) =>
    (t.mkvOnly && container === "mp4") || (t.mp4Only && container === "mkv");
  const targetTitle = (t: (typeof TARGET_CODECS)[number]) =>
    t.mkvOnly ? "MKV uniquement" : t.mp4Only ? "MP4 uniquement" : t.label;

  // Résumé : codecs présents, sinon tous. Les codecs image comptent comme copiés.
  let summarySrcs = $derived(presentList.length > 0 ? presentList : [...KNOWN_SUB_CODECS, DEFAULT_SRC]);
  let convertCount = $derived(summarySrcs.filter((s) => !IMAGE_BASED.has(s.id) && getRule(s.id).action === "convert").length);
  let copyCount    = $derived(summarySrcs.length - convertCount);

  /* ── Extraction ─────────────────────────────────────────────────────────── */

  const FORMATS: { val: SubExtractFormat; label: string }[] = [
    { val: "srt", label: "SRT" },
    { val: "ass", label: "ASS" },
  ];
  const NAMINGS: { val: SubExtractNaming; label: string; hint: string }[] = [
    { val: "source",  label: "Source",  hint: "Nom du fichier d'origine" },
    { val: "cleaned", label: "Nettoyé", hint: "Nom nettoyé, comme la sortie vidéo" },
  ];
  const DESTS: { val: SubExtractPathMode; label: string }[] = [
    { val: "source",    label: "Dossier source"  },
    { val: "downloads", label: "Téléchargements" },
    { val: "custom",    label: "Personnalisé…"   },
  ];

  async function browse() {
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const selected = await dialog.open({ directory: true });
      if (selected && typeof selected === "string") encoder.setSubExtractCustomPath(selected);
    } catch (e) {
      console.error("Plugin dialog non disponible", e);
    }
  }
</script>

{#snippet ruleRow(src: Src, present: boolean)}
  {@const rule = getRule(src.id)}
  {@const isImage = IMAGE_BASED.has(src.id)}
  {@const isCopy = isImage || rule.action === "copy"}
  <div class="row" role="group" aria-label="Règle pour {src.label}">
    <div class="src">
      <span class="badge" class:badge--present={present}>{src.label}</span>
      {#if present}<span class="dot" title="Présent dans vos fichiers"></span>{/if}
      {#if isImage}<span class="tag" title="Codec image : conversion en texte impossible">image</span>{/if}
    </div>

    {#if isImage}
      <span class="muted forced">Copie forcée</span>
    {:else}
      <div class="seg" role="radiogroup" aria-label="Action pour {src.label}">
        <button type="button" role="radio" aria-checked={isCopy} class="seg-btn" class:seg-btn--on={isCopy}
          onclick={() => setAction(src.id, "copy")}>Copier</button>
        <button type="button" role="radio" aria-checked={!isCopy} class="seg-btn" class:seg-btn--on={!isCopy}
          onclick={() => setAction(src.id, "convert")}>Convertir</button>
      </div>
    {/if}

    <div class="target">
      {#if isCopy}
        <span class="muted">Piste conservée telle quelle</span>
      {:else}
        <span class="arrow" aria-hidden="true">→</span>
        <div class="pills" role="radiogroup" aria-label="Format cible pour {src.label}">
          {#each TARGET_CODECS as t (t.id)}
            <button type="button" role="radio" aria-checked={rule.targetCodec === t.id} disabled={targetBlocked(t)}
              class="pill" class:pill--on={rule.targetCodec === t.id} title={targetTitle(t)}
              onclick={() => setTarget(src.id, t.id)}>{t.label}</button>
          {/each}
        </div>
      {/if}
    </div>
  </div>
{/snippet}

<section class="tab">
  <header class="head">
    <h2 class="title">Sous-titres</h2>
    <p class="desc">Pour chaque codec source : conserver la piste telle quelle, ou la convertir. Configure aussi l'extraction des pistes intégrées.</p>
  </header>

  <!-- ── Règles par codec ──────────────────────────────────────────────────── -->
  <div class="block">
    <div class="block-head">
      <h3 class="block-title">Règles par codec source</h3>
      <span class="summary" aria-live="polite">
        {copyCount} conservé{copyCount > 1 ? "s" : ""} · {convertCount} converti{convertCount > 1 ? "s" : ""}
      </span>
    </div>

    {#if presentList.length > 0}
      <p class="group-label">Présents dans vos fichiers</p>
      <div class="rows">
        {#each presentList as src (src.id)}{@render ruleRow(src, true)}{/each}
      </div>
      <button type="button" class="fold" aria-expanded={showOthers} onclick={() => (othersOpen = !othersOpen)}>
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

  <!-- ── Extraction ────────────────────────────────────────────────────────── -->
  <div class="block">
    <div class="block-head">
      <h3 class="block-title">Extraction des pistes</h3>
    </div>

    <div class="card">
      <div class="two">
        <div class="field">
          <span class="label" id="fmt-label">Format de sortie</span>
          <div class="seg" role="radiogroup" aria-labelledby="fmt-label">
            {#each FORMATS as f (f.val)}
              <button type="button" role="radio" aria-checked={encoder.subExtractFormat === f.val} class="seg-btn"
                class:seg-btn--on={encoder.subExtractFormat === f.val}
                onclick={() => encoder.setSubExtractFormat(f.val)}>{f.label}</button>
            {/each}
          </div>
        </div>

        <div class="field">
          <span class="label" id="naming-label">Nommage</span>
          <div class="seg" role="radiogroup" aria-labelledby="naming-label">
            {#each NAMINGS as n (n.val)}
              <button type="button" role="radio" aria-checked={encoder.subExtractNaming === n.val} class="seg-btn"
                class:seg-btn--on={encoder.subExtractNaming === n.val} title={n.hint}
                onclick={() => encoder.setSubExtractNaming(n.val)}>{n.label}</button>
            {/each}
          </div>
        </div>
      </div>

      <div class="field">
        <span class="label" id="dest-label">Dossier de destination</span>
        <div class="seg seg--wrap" role="radiogroup" aria-labelledby="dest-label">
          {#each DESTS as d (d.val)}
            <button type="button" role="radio" aria-checked={encoder.subExtractPathMode === d.val} class="seg-btn"
              class:seg-btn--on={encoder.subExtractPathMode === d.val}
              onclick={() => encoder.setSubExtractPathMode(d.val)}>{d.label}</button>
          {/each}
        </div>

        {#if encoder.subExtractPathMode === "custom"}
          <div class="path">
            <input type="text" class="path-input" value={encoder.subExtractCustomPath} placeholder="Chemin complet du dossier…"
              aria-label="Chemin du dossier de destination"
              oninput={(e) => encoder.setSubExtractCustomPath((e.target as HTMLInputElement).value)} />
            <button type="button" class="browse" aria-label="Parcourir" title="Parcourir" onclick={browse}>
              <FolderOpen size={14} />
            </button>
          </div>
          {#if !encoder.subExtractCustomPath}
            <p class="note"><Info size={12} aria-hidden="true" /> Indiquez un dossier, sinon l'extraction n'a pas de destination.</p>
          {/if}
        {/if}
      </div>
    </div>
  </div>
</section>

<style>
  .tab { padding: 24px 28px; max-width: 660px; display: flex; flex-direction: column; gap: 22px; }
  .head { padding-bottom: 14px; border-bottom: 1px solid var(--color-border); }
  .title { margin: 0 0 4px; font-size: var(--fs-lg); font-weight: 600; letter-spacing: -0.02em; color: var(--color-text); }
  .desc { margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); }

  .block { display: flex; flex-direction: column; gap: 10px; }
  .block-head { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 4px 12px; }
  .block-title { margin: 0; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .summary { font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .group-label { margin: 2px 0 -2px; font-size: var(--fs-2xs); text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-subtext2); }

  /* Règles */
  .rows { display: flex; flex-direction: column; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); overflow: hidden; }
  .row { display: grid; grid-template-columns: 130px 150px 1fr; align-items: center; gap: 8px 14px; padding: 8px 12px; }
  .row + .row { border-top: 1px solid var(--color-border); }
  .src { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .badge { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .badge--present { color: var(--color-text); }
  .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); flex-shrink: 0; }
  .tag { padding: 0 6px; font-size: var(--fs-2xs); color: var(--color-subtext); border: 1px solid var(--color-border); border-radius: var(--r-ctl); }
  .forced { white-space: nowrap; }

  .seg { display: inline-flex; width: fit-content; border: 1px solid var(--color-border); border-radius: var(--radius-sm); overflow: hidden; background: var(--color-panel); }
  .seg--wrap { flex-wrap: wrap; }
  .seg-btn { padding: 4px 11px; border: none; background: transparent; color: var(--color-subtext); font-size: var(--fs-xs); font-weight: 500; cursor: pointer; transition: background calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1)); }
  .seg-btn + .seg-btn { border-left: 1px solid var(--color-border); }
  .seg-btn:hover:not(.seg-btn--on) { color: var(--color-text); background: color-mix(in srgb, var(--color-text) 5%, transparent); }
  .seg-btn--on { color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 12%, var(--color-panel)); }

  .target { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .arrow { color: var(--color-subtext2); }
  .muted { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .pills { display: inline-flex; gap: 4px; flex-wrap: wrap; }
  .pill { padding: 2px 9px; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); cursor: pointer; color: var(--color-subtext); border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: transparent; }
  .pill:hover:not(:disabled):not(.pill--on) { border-color: var(--color-subtext2); color: var(--color-text); }
  .pill--on { color: var(--color-accent); border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-border)); background: color-mix(in srgb, var(--color-accent) 10%, transparent); }
  .pill:disabled { opacity: 0.4; cursor: not-allowed; }

  .fold { display: inline-flex; align-items: center; gap: 5px; align-self: flex-start; padding: 0; border: none; background: transparent; cursor: pointer; font-size: var(--fs-xs); color: var(--color-subtext); }
  .fold:hover { color: var(--color-text); }
  .fold :global(.chev--closed) { transform: rotate(-90deg); }

  /* Extraction */
  .card { display: flex; flex-direction: column; gap: 14px; padding: 14px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); }
  .two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
  .field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .label { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .path { display: flex; gap: 6px; }
  .path-input { flex: 1; min-width: 0; padding: 5px 9px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); background: var(--color-panel); border: 1px solid var(--color-border); border-radius: var(--radius-sm); outline: none; }
  .path-input:focus { border-color: var(--color-accent); }
  .browse { display: inline-flex; align-items: center; justify-content: center; width: 30px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-panel); color: var(--color-subtext); cursor: pointer; }
  .browse:hover { color: var(--color-accent); border-color: var(--color-accent); }
  .note { display: flex; align-items: center; gap: 5px; margin: 0; font-size: var(--fs-xs); color: var(--color-warning, #d29922); }

  :is(.seg-btn, .pill, .fold, .browse):focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }

  @media (max-width: 560px) {
    .row { grid-template-columns: 1fr auto; }
    .target { grid-column: 1 / -1; }
    .two { grid-template-columns: 1fr; }
  }
</style>