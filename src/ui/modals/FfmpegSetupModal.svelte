<script lang="ts">
  import { ffmpegSetup as s } from "$lib/stores/app/ffmpegSetup.svelte";
  import { Clapperboard, Download, FolderInput, CircleCheck, TriangleAlert, X, Check } from "@lucide/svelte";

  const d = $derived(s.detection);
  const running = $derived(["prepare", "download", "verify", "extract"].includes(s.phase));
  const working = $derived(running || s.phase === "applying" || s.phase === "checking");

  function mb(n: number): string {
    return (n / (1024 * 1024)).toFixed(n >= 100 * 1024 * 1024 ? 0 : 1);
  }

  /** Pourquoi le FFmpeg configuré ne convient pas. */
  const problem = $derived.by(() => {
    if (!d) return "FFmpeg est nécessaire pour analyser et encoder vos vidéos.";
    if (!d.configuredExists) return "FFmpeg est introuvable à l'emplacement configuré.";
    if (!d.configuredExecutable) return "Le fichier configuré n'est pas un FFmpeg exécutable.";
    if (!d.ffprobePresent) return "ffprobe.exe est introuvable à côté de ffmpeg.exe.";
    return "";
  });

  const phaseLabel = $derived(
    s.phase === "prepare"  ? "Préparation…" :
    s.phase === "download" ? "Téléchargement de FFmpeg…" :
    s.phase === "verify"   ? "Vérification de l'intégrité (SHA-256)…" :
    s.phase === "extract"  ? "Installation…" :
    s.phase === "applying" ? "Enregistrement…" :
    s.phase === "checking" ? "Recherche de FFmpeg…" : "",
  );

  function onKeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && s.visible && !working) s.close();
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if s.visible}
  <div class="backdrop" role="presentation"></div>
  <div class="win" role="dialog" aria-modal="true" aria-labelledby="ffs-title" data-surface="modal">
    <div class="titlebar">
      <div class="titlebar-left">
        <div class="win-icon"><Clapperboard class="w-3.5 h-3.5" style="color:var(--color-accent);" /></div>
        <span id="ffs-title" class="win-title">Configuration de FFmpeg</span>
      </div>
      {#if !working}
        <button class="win-btn" onclick={() => s.close()} aria-label="Fermer"><X class="w-3.5 h-3.5" /></button>
      {/if}
    </div>

    <div class="body" aria-live="polite">
      {#if s.phase === "done"}
        <div class="state state--ok">
          <CircleCheck class="w-5 h-5 shrink-0" />
          <div>
            <strong>FFmpeg est prêt{s.doneVersion ? ` (v${s.doneVersion})` : ""}.</strong>
            <span class="path">{s.lastApplied}</span>
          </div>
        </div>
      {:else if running || s.phase === "applying" || s.phase === "checking"}
        <p class="lead">{phaseLabel}</p>
        {#if s.phase === "download"}
          <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"
               aria-valuenow={s.percent === null ? undefined : Math.round(s.percent)}>
            <div class="bar-fill" class:bar-fill--indet={s.percent === null}
                 style={s.percent === null ? "" : `width:${s.percent}%`}></div>
          </div>
          <div class="meta">
            <span>{mb(s.downloaded)}{s.total ? ` / ${mb(s.total)}` : ""} Mo</span>
            {#if s.percent !== null}<span>{Math.round(s.percent)} %</span>{/if}
          </div>
        {:else}
          <div class="bar"><div class="bar-fill bar-fill--indet"></div></div>
        {/if}
        {#if s.phase === "prepare" || s.phase === "download"}
          <div class="actions">
            <button type="button" class="btn btn-secondary" onclick={() => s.cancelDownload()}>Annuler</button>
          </div>
        {/if}
      {:else}
        {#if s.phase === "error" && s.error}
          <div class="state state--err">
            <TriangleAlert class="w-5 h-5 shrink-0" />
            <div><strong>L'opération a échoué.</strong><span>{s.error}</span></div>
          </div>
        {:else}
          <p class="lead">{problem}</p>
          <p class="sub">RenCodeX a besoin de <code>ffmpeg.exe</code> et <code>ffprobe.exe</code>. Choisissez une option :</p>
        {/if}

        {#if d && d.candidates.length > 0}
          <div class="group">
            <div class="group-title">Trouvé sur ce PC</div>
            {#each d.candidates as c (c.path)}
              <div class="cand">
                <div class="cand-info">
                  <span class="path" title={c.path}>{c.path}</span>
                  <span class="ver">
                    {c.version ? `v${c.version}` : "version inconnue"}{c.source === "rencodex" ? " · installé par RenCodeX" : ""}
                  </span>
                </div>
                <button type="button" class="btn btn-primary" onclick={() => s.apply(c.path)}>
                  <Check class="w-3.5 h-3.5" /> Utiliser
                </button>
              </div>
            {/each}
          </div>
        {/if}

        <div class="choices">
          <button type="button" class="choice choice--main" onclick={() => s.download()}>
            <Download class="w-4 h-4 shrink-0" />
            <span>
              <strong>Télécharger FFmpeg automatiquement</strong>
              <small>
                ≈ 200 Mo depuis GitHub (builds BtbN), intégrité vérifiée par SHA-256.
                Installé dans <code>{d?.installDir ?? "le dossier de données de RenCodeX"}</code>.
              </small>
            </span>
          </button>
          <button type="button" class="choice" onclick={() => s.browse()}>
            <FolderInput class="w-4 h-4 shrink-0" />
            <span>
              <strong>Localiser ffmpeg.exe…</strong>
              <small>Si FFmpeg est déjà installé ailleurs sur votre PC.</small>
            </span>
          </button>
        </div>

        <div class="actions">
          <button type="button" class="btn btn-secondary" onclick={() => s.close()}>Plus tard</button>
        </div>
      {/if}

      {#if s.phase === "done"}
        <div class="actions">
          <button type="button" class="btn btn-primary" onclick={() => s.close()}>Terminer</button>
        </div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed; inset: 0; z-index: 9970;
    background: rgba(0, 0, 0, 0.5);
  }
  .win {
    position: fixed; z-index: 9971;
    top: 50%; left: 50%; transform: translate(-50%, -50%);
    width: 520px; max-width: 92vw; max-height: 86vh;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6), 0 0 0 0.5px rgba(255, 255, 255, 0.04);
    display: flex; flex-direction: column; overflow: hidden;
  }
  .titlebar {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    height: 40px; padding: 0 6px 0 12px;
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0; user-select: none;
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
    background: transparent; border: none; border-radius: var(--radius-xs);
    color: var(--color-subtext); cursor: pointer;
  }
  .win-btn:hover { background: var(--color-surface-hover, rgba(255,255,255,0.06)); color: var(--color-text); }

  .body { padding: 20px; display: flex; flex-direction: column; gap: 14px; overflow-y: auto; }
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
    padding: 8px 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm, 6px);
    background: var(--color-surface);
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
  .choice--main { border-color: color-mix(in srgb, var(--color-accent) 45%, var(--color-border)); }
  .choice span { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .choice strong { font-size: var(--fs-sm); font-weight: 600; }
  .choice small  { font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; }

  .bar { height: 8px; border-radius: 4px; background: var(--color-surface); border: 1px solid var(--color-border); overflow: hidden; }
  .bar-fill { height: 100%; background: var(--color-accent); transition: width 0.12s linear; }
  .bar-fill--indet { width: 35%; animation: ffs-slide 1.1s ease-in-out infinite; }
  @keyframes ffs-slide { from { margin-left: -35%; } to { margin-left: 100%; } }
  .meta { display: flex; justify-content: space-between; font-size: var(--fs-xs); color: var(--color-subtext); }

  .actions { display: flex; justify-content: flex-end; gap: 8px; }
</style>
