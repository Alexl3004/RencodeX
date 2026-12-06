<script lang="ts">
  import { Button, Modal } from "#components/base";
  import { ffmpegSetup as s } from "#lib/stores/app/ffmpegSetup.svelte";
  import { ChevronRight, Clapperboard, Download, FolderInput, CircleCheck, TriangleAlert, Check } from "@lucide/svelte";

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
</script>

{#if s.visible}
  <Modal
    title="Configuration de FFmpeg"
    icon={Clapperboard}
    size="md"
    busy={working}
    closeOnBackdrop={false}
    onclose={() => s.close()}
  >
    <div class="body" aria-live="polite">
      {#if s.phase === "done"}
        <div class="state state--ok">
          <CircleCheck class="ico" aria-hidden="true" />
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
            <Button variant="secondary" onclick={() => s.cancelDownload()}>Annuler</Button>
          </div>
        {/if}
      {:else}
        {#if s.phase === "error" && s.error}
          <div class="state state--err">
            <TriangleAlert class="ico" aria-hidden="true" />
            <div><strong>L'opération a échoué.</strong><span>{s.error}</span></div>
          </div>
        {:else}
          <p class="lead">{problem}</p>
          <p class="sub">RenCodeX a besoin de <code>ffmpeg.exe</code> et <code>ffprobe.exe</code>. Choisissez une option :</p>
        {/if}

        {#if d && d.candidates.length > 0}
          <div class="group">
            <div class="group-title section-title">Trouvé sur ce PC</div>
            {#each d.candidates as c (c.path)}
              <div class="cand">
                <div class="cand-info">
                  <span class="path" title={c.path}>{c.path}</span>
                  <span class="ver">
                    {c.version ? `v${c.version.replace(/^n(?=\d)/, "")}` : "version inconnue"}{c.source === "rencodex" ? " · installé par RenCodeX" : ""}
                  </span>
                </div>
                <Button variant="primary" onclick={() => s.apply(c.path)}>
                  <Check class="ico" /> Utiliser
                </Button>
              </div>
            {/each}
          </div>
        {/if}

        <div class="choices">
          <Button variant="ghost" class="choice" onclick={() => s.download()}>
            <Download class="ico" aria-hidden="true" />
            <span>
              <strong>Télécharger FFmpeg automatiquement</strong>
              <small>
                ≈ 200 Mo depuis GitHub (builds BtbN), intégrité vérifiée par SHA-256.
                Installé dans <code>{d?.installDir ?? "le dossier de données de RenCodeX"}</code>.
              </small>
            </span>
            <ChevronRight class="ico choice-chev" aria-hidden="true" />
          </Button>
          <Button variant="ghost" class="choice" onclick={() => s.browse()}>
            <FolderInput class="ico" aria-hidden="true" />
            <span>
              <strong>Localiser ffmpeg.exe…</strong>
              <small>Si FFmpeg est déjà installé ailleurs sur votre PC.</small>
            </span>
            <ChevronRight class="ico choice-chev" aria-hidden="true" />
          </Button>
        </div>

        <div class="actions">
          <Button variant="ghost" onclick={() => s.close()}>Plus tard</Button>
        </div>
      {/if}

      {#if s.phase === "done"}
        <div class="actions">
          <Button variant="primary" onclick={() => s.close()}>Terminer</Button>
        </div>
      {/if}
    </div>
  </Modal>
{/if}

<style>
  /* --bleed = marge du corps de la fenêtre : les listes s'étendent bord à bord. */
  .body { --bleed: var(--sp-5); display: flex; flex-direction: column; gap: var(--sp-6); }
  .lead { margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .sub  { margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.5; }
  code  { font-family: var(--font-mono), monospace; font-size: 0.92em; word-break: break-all; }

  /* États : icône de couleur sémantique, texte. */
  .state { display: flex; gap: var(--sp-4); align-items: flex-start; font-size: var(--fs-sm); line-height: 1.5; }
  .state div { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .state strong { color: var(--color-text); }
  .state--ok  { color: var(--color-success); }
  /* Maquette L5-21 : l'échec dans une carte marquée d'un liseré rouge. */
  .state--err { color: var(--color-danger); padding: var(--sp-5); background: var(--color-layer-1); border: 1px solid var(--color-border); border-left: 3px solid var(--color-danger); border-radius: var(--r-card); }
  .state span { color: var(--color-subtext); word-break: break-word; }

  .group { display: flex; flex-direction: column; gap: var(--sp-3); }
  .cand { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-5); padding: var(--sp-4) var(--sp-5); background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .cand-info { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .path { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ver  { font-size: var(--fs-xs); color: var(--color-subtext); }

  /* Maquette L5-20 : chaque option est une carte (icône dans un carré, titre, explication, chevron). */
  .choices { display: flex; flex-direction: column; gap: var(--sp-4); }
  .choices :global(.btn.choice) {
    display: flex; gap: var(--sp-5); align-items: center; justify-content: flex-start; min-height: 0;
    padding: var(--sp-5); text-align: left; font-weight: 400;
    border: 1px solid var(--color-border); border-radius: var(--r-card); background-color: var(--color-layer-1); color: var(--color-text);
  }
  .choices :global(.btn.choice > svg:first-child) { flex: none; box-sizing: content-box; padding: var(--sp-3); border-radius: var(--r-ctl); background: var(--color-layer-3); color: var(--color-text); }
  .choices :global(.btn.choice > .choice-chev) { flex: none; margin-left: auto; color: var(--color-subtext); }
  .choices :global(.choice span) { flex: 1 1 auto; display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .choices :global(.choice strong) { font-size: var(--fs-body-lg); font-weight: 600; }
  .choices :global(.choice small) { font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; white-space: normal; }

  /* Téléchargement : barre fine ; l'indéterminé glisse (indicateur d'activité, comme un spinner). */
  /* Piste en voile (la fenêtre est déjà sur la couche de --color-track) : même fond que l'interrupteur éteint. */
  .bar { height: 4px; border-radius: var(--radius-full); background: var(--pressed-veil); overflow: hidden; }
  .bar-fill { height: 100%; border-radius: inherit; background: var(--color-accent-fill); transition: width calc(0.12s * var(--motion-scale, 1)) linear; box-shadow: var(--sh-fill-edge); }
  .bar-fill--indet { width: 35%; animation: ffs-slide 1.1s ease-in-out infinite; }
  /* translateX (composité) : % relatifs à la barre (35 % de la piste) → 100 / 35 ≈ 286 % pour sortir à droite. */
  @keyframes ffs-slide { from { transform: translateX(-100%); } to { transform: translateX(286%); } }
  .meta { display: flex; justify-content: space-between; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }

  .actions { display: flex; justify-content: flex-end; gap: var(--sp-4); }
</style>