<script lang="ts">
  import { onMount } from "svelte";
  import {
    RefreshCw,
    Download,
    CircleCheck,
    CircleArrowUp,
    AlertTriangle,
    ChevronDown,
  } from "@lucide/svelte";
  import { about } from "$lib/stores/app/about.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { changelog } from "$lib/stores/app/changelog.svelte";
  import { marked } from "marked";
  import DOMPurify from "dompurify";

  onMount(async () => {
    await about.init();
    changelog.loadAll();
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

  // Les notes viennent du réseau : toujours nettoyées par DOMPurify avant affichage.
  const renderNotes = (md: string) =>
    DOMPurify.sanitize(marked.parse(md, { async: false }) as string);
</script>

<section class="content-section" data-anchor-root>
  <header class="section-header">
    <div>
      <h2 class="section-title">À propos</h2>
      <p class="section-desc">
        Version installée de RenCodeX et vérification des mises à jour.
      </p>
    </div>
  </header>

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

  <!-- ── Journal des modifications ─────────────────────────────────────────── -->
  <div class="card">
    <div class="card-head">
      <span class="section-label">Journal des modifications</span>
    </div>

    {#if changelog.listLoading}
      <span class="status--muted history-state">
        <RefreshCw class="w-3.5 h-3.5 spin" aria-hidden="true" />
        Chargement…
      </span>
    {:else if changelog.listError}
      <span class="status--error history-state">
        <AlertTriangle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {changelog.listError}
      </span>
      <div class="actions">
        <button
          type="button"
          class="btn btn-secondary"
          onclick={() => changelog.loadAll(true)}
        >
          <RefreshCw class="w-3.5 h-3.5" aria-hidden="true" />
          Réessayer
        </button>
      </div>
    {:else if changelog.releases.length === 0}
      <span class="status--muted history-state"
        >Aucune note de version publiée.</span
      >
    {:else}
      <div class="releases">
        {#each changelog.releases as r (r.version)}
          {@const date = formatPublished(r.published_at)}
          <details class="release" open={r.version === about.version}>
            <summary>
              <span class="rel-ver">v{r.version}</span>
              {#if r.version === about.version}<span class="rel-current"
                  >installée</span
                >{/if}
              {#if date}<span class="rel-date">{date}</span>{/if}
              <ChevronDown class="chev w-3.5 h-3.5" aria-hidden="true" />
            </summary>
            <!-- Contenu nettoyé par DOMPurify -->
            <div class="rel-body">{@html renderNotes(r.body)}</div>
          </details>
        {/each}
      </div>
    {/if}
  </div>
</section>

<style>
  .content-section {
    padding: 28px 32px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .section-header {
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
  }
  .section-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 6px;
  }
  .section-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.6;
    max-width: 380px;
    margin: 0;
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px 18px;
    background: var(--color-panel2);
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

  .history-state {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--fs-sm);
    line-height: 1.5;
  }
  .history-state.status--error {
    color: var(--color-danger);
  }

  .releases {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .release {
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
  }
  .release summary {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 8px;
    padding: 8px 12px;
    text-align: left;
    cursor: pointer;
    list-style: none;
    user-select: none;
  }
  .release summary::-webkit-details-marker {
    display: none;
  }
  .release summary:hover {
    background: var(--color-panel);
  }
  .release summary:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: -2px;
  }
  .release summary :global(.chev) {
    color: var(--color-subtext);
    transition: transform calc(0.12s * var(--motion-scale, 1)) ease;
    flex-shrink: 0;
  }
  .release[open] summary :global(.chev) {
    transform: rotate(180deg);
  }
  .rel-ver {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-text);
  }
  .rel-current {
    font-size: var(--fs-xs);
    padding: 1px 7px;
    border-radius: var(--r-ctl);
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 30%, transparent);
  }
  .rel-date {
    margin-left: auto;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }

  .rel-body {
    padding: 4px 14px 12px;
    font-size: var(--fs-sm);
    line-height: 1.55;
    color: var(--color-text);
    border-top: 1px solid var(--color-border);
  }
  .rel-body :global(p) {
    margin: 6px 0;
  }
  .rel-body :global(h1),
  .rel-body :global(h2),
  .rel-body :global(h3) {
    font-size: var(--fs-sm);
    font-weight: 600;
    margin: 10px 0 4px;
  }
  .rel-body :global(ul) {
    margin: 4px 0;
    padding-left: 18px;
    list-style: disc;
  }
  .rel-body :global(a) {
    color: var(--color-accent);
    text-decoration: underline;
  }
  .rel-body :global(code) {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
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
