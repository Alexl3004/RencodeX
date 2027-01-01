<script lang="ts">
  import { Button, Modal } from "#components/base";
  import { ffmpegSetup as s } from "#lib/stores/app/ffmpegSetup.svelte";
  import { Circle, CircleCheck, Download, FolderInput, LoaderCircle, TriangleAlert } from "@lucide/svelte";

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

  /** Étapes de l'installation, dans l'ordre. */
  const STEPS = [
    { id: "prepare", label: "Préparation" },
    { id: "download", label: "Téléchargement" },
    { id: "verify", label: "Vérification de l'intégrité (SHA-256)" },
    { id: "extract", label: "Installation" },
  ] as const;
  const at = $derived(STEPS.findIndex((x) => x.id === s.phase));
  const subtitle = $derived(
    s.phase === "done" ? "Tout est en place" : running ? "Installation en cours"
    : s.phase === "applying" ? "Enregistrement…" : s.phase === "checking" ? "Recherche de FFmpeg…"
    : "Nécessaire pour analyser et encoder vos vidéos",
  );
  const found = $derived(d?.candidates ?? []);
  const version = (v: string | null) => (v ? `FFmpeg ${v.replace(/^n(?=\d)/, "")}` : "FFmpeg, version inconnue");
</script>

{#snippet track(percent: number | null)}
  <div class="bar" role="progressbar" aria-label="Avancement" aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent === null ? undefined : Math.round(percent)}>
    <div class="bar-fill" class:bar-fill--indet={percent === null} style:width={percent === null ? null : `${percent}%`}></div>
  </div>
{/snippet}

{#if s.visible}
  <Modal title="Configurer FFmpeg" {subtitle} width={640} lead dim flush busy={working} closeOnBackdrop={false} onclose={() => s.close()}>
    <div class="body" aria-live="polite">
      {#if s.phase === "done"}
        <div class="box"><div class="line">
          <CircleCheck class="ico ok" aria-hidden="true" />
          <div><strong>FFmpeg{s.doneVersion ? ` ${s.doneVersion}` : ""} est prêt</strong><small class="cut" title={s.lastApplied}>{s.lastApplied}</small></div>
        </div></div>
      {:else if running}
        {#if s.phase === "download"}
          {#if s.percent !== null}<strong class="big">{Math.round(s.percent)} %</strong>{/if}
          {@render track(s.percent)}
          <small>{mb(s.downloaded)}{s.total ? ` sur ${mb(s.total)}` : ""} Mo</small>
        {:else}
          {@render track(null)}
        {/if}
        <ol>
          {#each STEPS as x, i (x.id)}
            <li class:todo={i > at} aria-current={i === at ? "step" : undefined}>
              {#if i < at}<CircleCheck class="ico-sm ok" aria-hidden="true" />{:else if i === at}<LoaderCircle class="ico-sm animate-spin" aria-hidden="true" />{:else}<Circle class="ico-sm" aria-hidden="true" />{/if}
              {x.label}
            </li>
          {/each}
        </ol>
      {:else if working}
        {@render track(null)}
      {:else}
        {#if s.phase === "error" && s.error}
          <div class="box"><div class="line">
            <TriangleAlert class="ico bad" aria-hidden="true" />
            <div><strong>L'opération a échoué</strong><small>{s.error}</small></div>
          </div></div>
        {:else if problem}
          <p>{problem} RenCodeX a besoin de <code>ffmpeg.exe</code> et <code>ffprobe.exe</code>.</p>
        {/if}

        {#if found.length > 0}
          <section>
            <h3>Trouvé sur ce PC</h3>
            <div class="box">
              {#each found as x, i (x.path)}
                <div class="line">
                  <CircleCheck class="ico ok" aria-hidden="true" />
                  <div><strong>{version(x.version)}</strong><small class="cut" title={x.path}>{x.source === "rencodex" ? "Installé par RenCodeX · " : ""}{x.path}</small></div>
                  <Button variant={i === 0 ? "primary" : "secondary"} onclick={() => s.apply(x.path)}>Utiliser</Button>
                </div>
              {/each}
            </div>
          </section>
        {/if}
        <section>
          {#if found.length > 0}<h3>Autres solutions</h3>{/if}
          <div class="box">
            <div class="line">
              <Download class="ico" aria-hidden="true" />
              <div><strong>Télécharger automatiquement</strong>
                <small title={d?.installDir}>Environ 200 Mo depuis GitHub (builds BtbN), intégrité vérifiée par SHA-256. Installé dans le dossier de données de RenCodeX.</small></div>
              <Button variant={found.length > 0 ? "secondary" : "primary"} onclick={() => s.download()}>Télécharger</Button>
            </div>
            <div class="line">
              <FolderInput class="ico" aria-hidden="true" />
              <div><strong>Il est ailleurs sur ce PC</strong><small>Indiquez où se trouve ffmpeg.exe.</small></div>
              <Button onclick={() => s.browse()}>Parcourir…</Button>
            </div>
          </div>
        </section>
      {/if}
    </div>
    {#snippet footer()}
      <span></span>
      {#if s.phase === "done"}<Button variant="primary" onclick={() => s.close()}>Terminer</Button>
      {:else if working}<Button disabled={s.phase !== "prepare" && s.phase !== "download"} onclick={() => s.cancelDownload()}>Annuler</Button>
      {:else}<Button variant="ghost" onclick={() => s.close()}>Plus tard</Button>{/if}
    {/snippet}
  </Modal>
{/if}

<style>
  .body { display: flex; flex-direction: column; gap: var(--sp-5); padding: var(--sp-6) var(--sp-7) var(--sp-7); overflow-y: auto; font-size: var(--fs-sm); color: var(--color-text); }
  .body > * { flex: none; }
  p { margin: 0; line-height: 1.5; }
  code { font-family: var(--font-mono), monospace; font-size: 0.92em; }
  h3 { margin: 0 0 var(--sp-4); font-size: var(--fs-body); font-weight: 600; }
  strong { font-weight: 600; }
  small { font-size: var(--fs-xs); line-height: 1.5; overflow-wrap: anywhere; color: var(--color-subtext); }
  .cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .big { font-size: var(--fs-display); line-height: 1.3; font-variant-numeric: tabular-nums; }

  .box { background: var(--color-layer-2); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .line { display: flex; align-items: center; gap: var(--sp-5); min-height: 56px; padding: var(--sp-4) var(--sp-5); }
  .line + .line { border-top: 1px solid var(--color-border); }
  .line > div { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .line > :global(svg) { flex: none; color: var(--color-subtext); }
  .line > :global(.btn) { flex: none; }
  .body :global(svg.ok) { color: var(--color-success); }
  .body :global(svg.bad) { color: var(--color-danger); }

  ol { margin: 0; padding: 0; list-style: none; }
  li { display: flex; align-items: center; gap: var(--sp-4); min-height: 28px; }
  .todo { color: var(--color-subtext); }

  /* Piste en voile : même fond que l'interrupteur éteint. L'indéterminé glisse (indicateur d'activité, comme un spinner). */
  .bar { height: 4px; border-radius: var(--radius-full); background: var(--pressed-veil); overflow: hidden; }
  .bar-fill { height: 100%; border-radius: inherit; background: var(--color-accent-fill); transition: width calc(0.12s * var(--motion-scale, 1)) linear; box-shadow: var(--sh-fill-edge); }
  .bar-fill--indet { width: 35%; animation: ffs-slide 1.1s ease-in-out infinite; }
  /* translateX (composité) : % relatifs à la barre (35 % de la piste) → 100 / 35 ≈ 286 % pour sortir à droite. */
  @keyframes ffs-slide { from { transform: translateX(-100%); } to { transform: translateX(286%); } }
</style>
