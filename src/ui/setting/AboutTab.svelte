<script lang="ts">
  import { onMount } from "svelte";
  import {
    RefreshCw,
    Download,
    CircleCheck,
    CircleArrowUp,
    AlertTriangle,
  } from "@lucide/svelte";
  import { about } from "#lib/stores/app/about.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import TmdbAttribution from "./TmdbAttribution.svelte";
  import { Button, SettingGroup, SettingRow } from "#components/base";
  import { onboarding } from "#lib/stores/app/onboarding.svelte";
  import { tour } from "#lib/stores/app/tour.svelte";

  onMount(async () => {
    await about.init();
    // Ouverture de l'onglet : on vérifie si rien n'a encore été fait (ou si la
    // vérification du démarrage a échoué, ex. hors-ligne). Une mise à jour déjà
    // détectée au démarrage est conservée et affichée telle quelle.
    if (about.status === "idle" || about.status === "error") about.checkNow();
  });

  const checking = $derived(about.status === "checking");
  const downloading = $derived(about.status === "downloading");
  const installing = $derived(about.status === "installing");
  const working = $derived(checking || downloading || installing);
  // Installer redémarre l'application : on refuse pendant un encodage.
  const installBlocked = $derived(encoder.encoding);

  function formatMB(bytes: number): string {
    return (bytes / (1024 * 1024)).toFixed(1);
  }

  function formatChecked(ts: number | null): string {
    if (ts === null) return "";
    return new Date(ts).toLocaleTimeString("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  // update.date n'est pas toujours de l'ISO strict : on n'affiche que si parsable.
  function formatPublished(raw: string | null): string | null {
    if (!raw) return null;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }

  const published = $derived(formatPublished(about.publishedAt));

</script>

<section class="content-section" data-anchor-root>

  <!-- ── Version installée ───────────────────────────────────────────────── -->
  <div class="card">
    <div class="app-line">
      <span class="app-name">RenCodeX</span>
      <span class="version-badge"
        >{about.version ? `v${about.version}` : "—"}</span
      >
    </div>
    <dl class="meta">
      <div class="meta-row">
        <dt>Encodeur</dt>
        <dd>H.265 / HEVC ou H.264 / AVC · NVENC</dd>
      </div>
      <div class="meta-row">
        <dt>Runtime Tauri</dt>
        <dd>{about.tauriVersion ?? "—"}</dd>
      </div>
    </dl>
  </div>

  <!-- ── Mises à jour ────────────────────────────────────────────────────── -->
  <div class="card">
    <div class="card-head">
      <span class="section-label">Mises à jour</span>
      {#if about.lastCheckedAt !== null && !checking}
        <span class="checked"
          >Dernière vérification : {formatChecked(about.lastCheckedAt)}</span
        >
      {/if}
    </div>

    <div class="status" aria-live="polite">
      {#if checking}
        <span class="status--muted">
          <RefreshCw class="w-3.5 h-3.5 spin" aria-hidden="true" />
          Recherche de mises à jour…
        </span>
      {:else if about.status === "uptodate"}
        <span class="status--ok">
          <CircleCheck class="w-3.5 h-3.5" aria-hidden="true" />
          RenCodeX est à jour.
        </span>
      {:else if about.status === "available"}
        <span class="status--accent">
          <CircleArrowUp class="w-3.5 h-3.5" aria-hidden="true" />
          Version {about.latestVersion} disponible{published
            ? ` — publiée le ${published}`
            : ""}.
        </span>
      {:else if downloading}
        <span class="status--accent">
          <Download class="w-3.5 h-3.5" aria-hidden="true" />
          Téléchargement de la version {about.latestVersion}…
        </span>
      {:else if installing}
        <span class="status--accent">
          <RefreshCw class="w-3.5 h-3.5 spin" aria-hidden="true" />
          Installation… l'application va redémarrer.
        </span>
      {:else if about.status === "error"}
        <span class="status--error">
          <AlertTriangle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Échec : {about.error}
        </span>
      {:else}
        <span class="status--muted">Aucune vérification effectuée.</span>
      {/if}
    </div>

    {#if downloading || installing}
      <div
        class="progress"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={about.progress !== null
          ? Math.round(about.progress)
          : undefined}
      >
        <div
          class="progress-bar"
          class:progress-bar--indeterminate={about.progress === null}
          style:width={about.progress !== null
            ? `${about.progress}%`
            : undefined}
        ></div>
      </div>
      {#if about.total}
        <span class="checked">
          {formatMB(about.downloaded)} / {formatMB(about.total)} Mo
        </span>
      {/if}
    {/if}

    {#if about.status === "available" && about.notes}
      <div class="notes-label">Notes de version</div>
      <pre class="notes">{about.notes}</pre>
    {/if}

    {#if about.status === "available" && installBlocked}
      <p class="warn">
        <AlertTriangle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Un encodage est en cours : terminez-le avant d'installer, car l'application
        redémarre.
      </p>
    {/if}

    <div class="actions">
      <button
        type="button"
        class="btn btn-secondary"
        onclick={() => about.checkNow()}
        disabled={working}
      >
        <RefreshCw
          class="w-3.5 h-3.5 {checking ? 'spin' : ''}"
          aria-hidden="true"
        />
        Vérifier les mises à jour
      </button>

      {#if about.status === "available"}
        <button
          type="button"
          class="btn btn-primary"
          onclick={() => about.install()}
          disabled={installBlocked}
        >
          <Download class="w-3.5 h-3.5" aria-hidden="true" />
          Installer v{about.latestVersion} et redémarrer
        </button>
      {/if}
    </div>
  </div>

  <!-- ── Attribution TMDB (même bloc que Paramètres › Détection) ─────────── -->
  <div class="card">
    <div class="card-head">
      <span class="section-label">Données de films et séries</span>
    </div>
    <TmdbAttribution />
  </div>

  <!-- Assistants : déplacés depuis Paramètres › FFmpeg (ils n'ont rien à voir avec le binaire). -->
  <SettingGroup title="Assistants">
    <SettingRow title="Assistant de configuration" description="Rouvre les étapes de premier démarrage.">
      <Button variant="secondary" onclick={() => onboarding.reopen()}>Relancer l'assistant de configuration</Button>
    </SettingRow>
    <SettingRow title="Visite guidée">
      <Button variant="secondary" onclick={() => tour.start()}>Revoir la visite guidée</Button>
    </SettingRow>
  </SettingGroup>
</section>

<style>
  .content-section {
    padding: var(--win-pad-page, 28px 32px);
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px 18px;
    background: var(--color-layer-1);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
  }
  .card-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }

  .app-line {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .app-name {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
  }
  .version-badge {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    padding: 2px 8px;
    border-radius: var(--r-ctl);
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 30%, transparent);
  }

  .meta {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .meta-row {
    display: flex;
    gap: 12px;
    font-size: var(--fs-sm);
  }
  .meta-row dt {
    width: 110px;
    color: var(--color-subtext);
  }
  .meta-row dd {
    margin: 0;
    color: var(--color-text);
    font-family: var(--font-mono), monospace;
  }

  .checked {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }

  .status {
    font-size: var(--fs-sm);
    min-height: 18px;
  }
  .status span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    line-height: 1.5;
  }
  .status--ok {
    color: var(--color-success);
  }
  .status--accent {
    color: var(--color-accent);
  }
  .status--error {
    color: var(--color-danger);
    align-items: flex-start;
  }
  .status--muted {
    color: var(--color-subtext);
  }

  .progress {
    height: 6px;
    border-radius: 999px;
    background: var(--color-border);
    overflow: hidden;
  }
  .progress-bar {
    height: 100%;
    background: var(--color-accent);
    transition: width calc(0.15s * var(--motion-scale, 1)) linear;
  }
  .progress-bar--indeterminate {
    width: 35%;
    animation: slide 1.1s ease-in-out infinite;
  }
  @keyframes slide {
    0% {
      transform: translateX(-100%);
    }
    100% {
      transform: translateX(300%);
    }
  }

  .notes-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .notes {
    margin: 0;
    max-height: 160px;
    overflow: auto;
    padding: 10px 12px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    line-height: 1.55;
    white-space: pre-wrap;
    color: var(--color-text);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
  }

  .warn {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    margin: 0;
    font-size: var(--fs-xs);
    line-height: 1.5;
    color: var(--color-warning);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  :global(.spin) {
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
