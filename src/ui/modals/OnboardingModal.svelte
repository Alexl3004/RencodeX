<script lang="ts">
  import { onboarding as o, ONBOARDING_STEPS } from "$lib/stores/app/onboarding.svelte";
  import { ffmpegSetup as ff } from "$lib/stores/app/ffmpegSetup.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { prefs } from "$lib/stores/prefs/prefs.store.svelte";
  import { Clapperboard, Download, FolderInput, CircleCheck, TriangleAlert, X, Check } from "@lucide/svelte";

  const d = $derived(ff.detection);
  const ready = $derived(!!d?.ready);
  const running = $derived(["prepare", "download", "verify", "extract", "applying", "checking"].includes(ff.phase));
  const presets = $derived(prefs.allEncodePresets());
  const isLast = $derived(o.step === 2);

  const phaseLabel = $derived(
    ff.phase === "prepare"  ? "Préparation…" :
    ff.phase === "download" ? "Téléchargement de FFmpeg…" :
    ff.phase === "verify"   ? "Vérification de l'intégrité (SHA-256)…" :
    ff.phase === "extract"  ? "Installation…" :
    ff.phase === "applying" ? "Enregistrement…" : "Recherche de FFmpeg…",
  );

  function mb(n: number): string {
    return (n / (1024 * 1024)).toFixed(n >= 100 * 1024 * 1024 ? 0 : 1);
  }
  function onKeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && o.visible && !running) o.skip();
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if o.visible}
  <div class="backdrop" role="presentation"></div>
  <div class="win" role="dialog" aria-modal="true" aria-labelledby="onb-title" data-surface="modal">
    <div class="titlebar">
      <div class="titlebar-left">
        <div class="win-icon"><Clapperboard class="w-3.5 h-3.5" style="color:var(--color-accent);" /></div>
        <span id="onb-title" class="win-title">Bienvenue dans RenCodeX</span>
      </div>
      {#if !running}
        <button class="win-btn" onclick={() => o.skip()} aria-label="Passer l'assistant"><X class="w-3.5 h-3.5" /></button>
      {/if}
    </div>

    <ol class="steps" aria-label="Étapes">
      {#each ONBOARDING_STEPS as label, i}
        <li class:active={i === o.step} class:done={i < o.step}>
          <span class="dot">{#if i < o.step}<Check class="w-3 h-3" />{:else}{i + 1}{/if}</span>
          {label}
        </li>
      {/each}
    </ol>

    <div class="body" aria-live="polite">
      {#if o.step === 0}
        <!-- ── FFmpeg ── -->
        {#if running}
          <p class="lead">{phaseLabel}</p>
          {#if ff.phase === "download"}
            <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"
                 aria-valuenow={ff.percent === null ? undefined : Math.round(ff.percent)}>
              <div class="bar-fill" class:bar-fill--indet={ff.percent === null}
                   style={ff.percent === null ? "" : `width:${ff.percent}%`}></div>
            </div>
            <div class="meta">
              <span>{mb(ff.downloaded)}{ff.total ? ` / ${mb(ff.total)}` : ""} Mo</span>
              {#if ff.percent !== null}<span>{Math.round(ff.percent)} %</span>{/if}
            </div>
          {:else}
            <div class="bar"><div class="bar-fill bar-fill--indet"></div></div>
          {/if}
          {#if ff.phase === "prepare" || ff.phase === "download"}
            <div class="actions"><button type="button" class="btn btn-secondary" onclick={() => ff.cancelDownload()}>Annuler</button></div>
          {/if}
        {:else if ready}
          <div class="state state--ok">
            <CircleCheck class="w-5 h-5 shrink-0" />
            <div>
              <strong>FFmpeg est prêt{d?.version ? ` (v${d.version})` : ""}.</strong>
              <span class="path">{d?.configuredPath}</span>
            </div>
          </div>
        {:else}
          {#if ff.phase === "error" && ff.error}
            <div class="state state--err">
              <TriangleAlert class="w-5 h-5 shrink-0" />
              <div><strong>L'opération a échoué.</strong><span>{ff.error}</span></div>
            </div>
          {:else}
            <p class="lead">FFmpeg est nécessaire pour analyser et encoder vos vidéos.</p>
            <p class="sub">RenCodeX a besoin de <code>ffmpeg.exe</code> et <code>ffprobe.exe</code>. Choisissez une option :</p>
          {/if}

          {#if d && d.candidates.length > 0}
            <div class="group">
              <div class="group-title">Trouvé sur ce PC</div>
              {#each d.candidates as c (c.path)}
                <div class="cand">
                  <div class="cand-info">
                    <span class="path" title={c.path}>{c.path}</span>
                    <span class="ver">{c.version ? `v${c.version}` : "version inconnue"}{c.source === "rencodex" ? " · installé par RenCodeX" : ""}</span>
                  </div>
                  <button type="button" class="btn btn-primary" onclick={() => ff.apply(c.path)}><Check class="w-3.5 h-3.5" /> Utiliser</button>
                </div>
              {/each}
            </div>
          {/if}

          <div class="choices">
            <button type="button" class="choice choice--main" onclick={() => ff.download()}>
              <Download class="w-4 h-4 shrink-0" />
              <span>
                <strong>Télécharger FFmpeg automatiquement</strong>
                <small>≈ 200 Mo depuis GitHub (builds BtbN), intégrité vérifiée par SHA-256.</small>
              </span>
            </button>
            <button type="button" class="choice" onclick={() => ff.browse()}>
              <FolderInput class="w-4 h-4 shrink-0" />
              <span>
                <strong>Localiser ffmpeg.exe…</strong>
                <small>Si FFmpeg est déjà installé ailleurs sur votre PC.</small>
              </span>
            </button>
          </div>
        {/if}

      {:else if o.step === 1}
        <!-- ── Dossier de sortie ── -->
        <p class="lead">Où enregistrer les fichiers encodés ?</p>
        <p class="sub">Ce dossier sera proposé à chaque démarrage. Vous pourrez le changer à tout moment.</p>
        <div class="cand">
          <div class="cand-info">
            <span class="path" title={encoder.outputDir}>{encoder.outputDir || "…"}</span>
            <span class="ver">{encoder.defaultOutputDir ? "Dossier par défaut choisi" : "Dossier Téléchargements (par défaut)"}</span>
          </div>
        </div>
        <div class="choices">
          <button type="button" class="choice choice--main" onclick={() => o.chooseOutputDir()}>
            <FolderInput class="w-4 h-4 shrink-0" />
            <span><strong>Choisir un dossier…</strong><small>Par exemple un disque dédié à vos vidéos.</small></span>
          </button>
          {#if encoder.defaultOutputDir}
            <button type="button" class="choice" onclick={() => o.keepDownloads()}>
              <Check class="w-4 h-4 shrink-0" />
              <span><strong>Revenir à Téléchargements</strong></span>
            </button>
          {/if}
        </div>
        {#if o.dirError}
          <div class="state state--err"><TriangleAlert class="w-5 h-5 shrink-0" /><div><span>{o.dirError}</span></div></div>
        {/if}

      {:else}
        <!-- ── Préréglage ── -->
        <p class="lead">Quel préréglage d'encodage utiliser par défaut ?</p>
        <p class="sub">C'est le point de départ de chaque session. Les autres restent disponibles en un clic.</p>
        <div class="choices" role="radiogroup" aria-label="Préréglage par défaut">
          {#each presets as p (p.id)}
            <label class="choice" class:choice--sel={o.presetId === p.id}>
              <input type="radio" name="onb-preset" value={p.id}
                     checked={o.presetId === p.id} onchange={() => (o.presetId = p.id)} />
              <span>
                <strong>{p.label}</strong>
                <small>{p.description ?? (p.videoMode === "copy" ? "Vidéo copiée sans réencodage" : `Qualité CQ ${p.crf} · NVENC ${p.preset}`)}</small>
              </span>
            </label>
          {/each}
        </div>
      {/if}
    </div>

    <div class="footer">
      <button type="button" class="btn btn-secondary" disabled={running} onclick={() => o.skip()}>Passer</button>
      <div class="spacer"></div>
      {#if o.step > 0}
        <button type="button" class="btn btn-secondary" disabled={running} onclick={() => o.back()}>Retour</button>
      {/if}
      <button type="button" class="btn btn-primary" disabled={running} onclick={() => o.next()}>
        {isLast ? "Terminer" : o.step === 0 && !ready ? "Continuer sans FFmpeg" : "Suivant"}
      </button>
    </div>
  </div>
{/if}

<style>
  .backdrop { position: fixed; inset: 0; z-index: 9980; background: rgba(0, 0, 0, 0.55); }
  .win {
    position: fixed; z-index: 9981; top: 50%; left: 50%; transform: translate(-50%, -50%);
    width: 560px; max-width: 94vw; max-height: 88vh;
    background: var(--color-panel); border: 1px solid var(--color-border); border-radius: var(--radius-md);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6), 0 0 0 0.5px rgba(255, 255, 255, 0.04);
    display: flex; flex-direction: column; overflow: hidden;
  }
  .titlebar {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    height: 40px; padding: 0 6px 0 12px; background: var(--color-surface);
    border-bottom: 1px solid var(--color-border); flex-shrink: 0; user-select: none;
  }
  .titlebar-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .win-icon {
    width: 24px; height: 24px; border-radius: var(--radius-xs);
    background: color-mix(in srgb, var(--color-accent) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 28%, transparent);
    display: flex; align-items: center; justify-content: center; flex-shrink: 0;
  }
  .win-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .win-btn {
    width: 28px; height: 28px; display: flex; align-items: center; justify-content: center;
    background: transparent; border: none; border-radius: var(--radius-xs); color: var(--color-subtext); cursor: pointer;
  }
  .win-btn:hover { background: var(--color-surface-hover, rgba(255,255,255,0.06)); color: var(--color-text); }

  .steps {
    display: flex; gap: 6px; margin: 0; padding: 12px 20px 0; list-style: none;
    font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .steps li { display: inline-flex; align-items: center; gap: 6px; flex: 1; }
  .steps li.active { color: var(--color-text); font-weight: 600; }
  .dot {
    width: 18px; height: 18px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
    border: 1px solid var(--color-border); font-size: 10px; flex-shrink: 0;
  }
  .steps li.active .dot { border-color: var(--color-accent); color: var(--color-accent); }
  .steps li.done .dot { background: var(--color-accent); border-color: var(--color-accent); color: var(--color-bg, #000); }

  .body { padding: 16px 20px 20px; display: flex; flex-direction: column; gap: 14px; overflow-y: auto; min-height: 220px; }
  .lead { margin: 0; font-size: var(--fs-md, 14px); font-weight: 600; color: var(--color-text); }
  .sub  { margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.5; }
  code  { font-family: var(--font-mono), monospace; font-size: 0.92em; word-break: break-all; }

  .state { display: flex; gap: 10px; align-items: flex-start; font-size: var(--fs-sm); line-height: 1.5; }
  .state div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .state--ok  { color: var(--color-success, #4ade80); }
  .state--err { color: var(--color-danger); }
  .state span { color: var(--color-subtext); word-break: break-word; }

  .group { display: flex; flex-direction: column; gap: 6px; }
  .group-title { font-size: var(--fs-xs); text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-subtext); }
  .cand {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 8px 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm, 6px); background: var(--color-surface);
  }
  .cand-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .path { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text);
          overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ver  { font-size: var(--fs-xs); color: var(--color-subtext); }

  .choices { display: flex; flex-direction: column; gap: 8px; }
  .choice {
    display: flex; gap: 12px; align-items: flex-start; text-align: left;
    padding: 12px 14px; border: 1px solid var(--color-border); border-radius: var(--radius-sm, 6px);
    background: var(--color-surface); color: var(--color-text); cursor: pointer;
  }
  .choice:hover { border-color: var(--color-accent); }
  .choice--main, .choice--sel { border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-border)); }
  .choice--sel { background: color-mix(in srgb, var(--color-accent) 8%, var(--color-surface)); }
  .choice input[type="radio"] { margin-top: 3px; accent-color: var(--color-accent); }
  .choice span { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .choice strong { font-size: var(--fs-sm); font-weight: 600; }
  .choice small  { font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; }

  .bar { height: 8px; border-radius: 4px; background: var(--color-surface); border: 1px solid var(--color-border); overflow: hidden; }
  .bar-fill { height: 100%; background: var(--color-accent); transition: width 0.12s linear; }
  .bar-fill--indet { width: 35%; animation: onb-slide 1.1s ease-in-out infinite; }
  @keyframes onb-slide { from { margin-left: -35%; } to { margin-left: 100%; } }
  .meta { display: flex; justify-content: space-between; font-size: var(--fs-xs); color: var(--color-subtext); }

  .actions { display: flex; justify-content: flex-end; gap: 8px; }
  .footer {
    display: flex; align-items: center; gap: 8px; padding: 12px 20px;
    border-top: 1px solid var(--color-border); background: var(--color-surface); flex-shrink: 0;
  }
  .spacer { flex: 1; }
</style>
