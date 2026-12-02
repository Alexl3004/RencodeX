<script lang="ts">
  import { onMount } from "svelte";
  import {
    RefreshCw,
    Download,
    CircleCheck,
    CircleArrowUp,
    AlertTriangle,
    Clapperboard,
  } from "@lucide/svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { about } from "#lib/stores/app/about.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import TmdbAttribution from "./TmdbAttribution.svelte";
  import { Button, SettingGroup, SettingPage, SettingRow, Switch } from "#components/base";
  import { explorerMenu } from "#lib/stores/app/explorerMenu.svelte";
  import { onboarding } from "#lib/stores/app/onboarding.svelte";
  import { tour } from "#lib/stores/app/tour.svelte";

  onMount(async () => {
    void explorerMenu.load();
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

<!-- Maquette L5-14 : une colonne — en-tête de l'application, mises à jour, notes de version, composants,
     assistants, intégration à Windows, mention TMDB. -->
<SettingPage title="À propos">
  <div class="ab">
    <header class="ab-head">
      <span class="ab-ico" aria-hidden="true"><Clapperboard /></span>
      <div>
        <h1 class="app-name">RenCodeX</h1>
        <span class="version-badge">{about.version ? `Version ${about.version}` : "Version —"}</span>
      </div>
    </header>

    <div class="ab-rows">
      <!-- ── Mises à jour ────────────────────────────────────────────────── -->
      <div class="card">
        <div class="card-line">
          <div class="card-text">
            <span class="card-title">Mises à jour</span>
            {#if about.lastCheckedAt !== null && !checking}
              <span class="checked">Dernière vérification : {formatChecked(about.lastCheckedAt)}</span>
            {/if}
          <div class="status" aria-live="polite">
            {#if checking}
              <span class="status--muted">
                <RefreshCw class="ico-sm spin" aria-hidden="true" />
                Recherche de mises à jour…
              </span>
            {:else if about.status === "uptodate"}
              <span class="status--ok">
                <CircleCheck class="ico-sm" aria-hidden="true" />
                RenCodeX est à jour.
              </span>
            {:else if about.status === "available"}
              <span class="status--accent">
                <CircleArrowUp class="ico-sm" aria-hidden="true" />
                Version {about.latestVersion} disponible{published
                  ? ` — publiée le ${published}`
                  : ""}.
              </span>
            {:else if downloading}
              <span class="status--accent">
                <Download class="ico-sm" aria-hidden="true" />
                Téléchargement de la version {about.latestVersion}…
              </span>
            {:else if installing}
              <span class="status--accent">
                <RefreshCw class="ico-sm spin" aria-hidden="true" />
                Installation… l'application va redémarrer.
              </span>
            {:else if about.status === "error"}
              <span class="status--error">
                <AlertTriangle class="ico-sm shrink-0" aria-hidden="true" />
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
              <AlertTriangle class="ico-sm shrink-0" aria-hidden="true" />
              Un encodage est en cours : terminez-le avant d'installer, car l'application
              redémarre.
            </p>
          {/if}
          </div>
          <div class="actions">
            <Button
              variant="secondary"
              onclick={() => about.checkNow()}
              disabled={working}
            >
              <RefreshCw
                class="ico-sm {checking ? 'spin' : ''}"
                aria-hidden="true"
              />
              Vérifier les mises à jour
            </Button>

            {#if about.status === "available"}
              <Button
                variant="primary"
                onclick={() => about.install()}
                disabled={installBlocked}
              >
                <Download class="ico-sm" aria-hidden="true" />
                Installer v{about.latestVersion} et redémarrer
              </Button>
            {/if}
          </div>
        </div>
      </div>
      <div class="card card-line">
        <div class="card-text">
          <span class="card-title">Notes de version</span>
          <span class="checked">{about.version ? `Ce qui a changé dans la version ${about.version}.` : "Ce qui a changé dans chaque version."}</span>
        </div>
        <Button variant="ghost" onclick={() => windows.open({ id: "help-changelog" })}>Journal des modifications</Button>
      </div>
    </div>

    <!-- ── Composants ─────────────────────────────────────────────────────── -->
    <section class="ab-sec" aria-labelledby="ab-comp">
      <h2 id="ab-comp" class="ab-h">Composants</h2>
      <dl class="meta">
        <div class="meta-row"><dt>Encodeur</dt><dd>H.265 / HEVC ou H.264 / AVC · NVENC</dd></div>
        <div class="meta-row"><dt>Runtime Tauri</dt><dd>{about.tauriVersion ?? "—"}</dd></div>
      </dl>
    </section>

    <!-- Assistants : déplacés depuis Paramètres › FFmpeg (ils n'ont rien à voir avec le binaire). -->
    <SettingGroup title="Assistants">
      <SettingRow title="Assistant de configuration" description="Rouvre les étapes de premier démarrage.">
        <Button variant="secondary" onclick={() => onboarding.reopen()}>Relancer l'assistant de configuration</Button>
      </SettingRow>
      <SettingRow title="Visite guidée">
        <Button variant="secondary" onclick={() => tour.start()}>Revoir la visite guidée</Button>
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="Intégration à Windows">
      <SettingRow
        title="Clic droit de l'Explorateur"
        description="« Ouvrir avec RenCodeX » sur les vidéos et « Ajouter à RenCodeX » sur les dossiers. Sous Windows 11 : dans « Afficher plus d'options »."
      >
        <Switch
          checked={explorerMenu.enabled}
          disabled={explorerMenu.busy}
          label="Ajouter RenCodeX au clic droit de l'Explorateur"
          onchange={(v) => void explorerMenu.set(v)}
        />
      </SettingRow>
    </SettingGroup>

    <!-- ── Attribution TMDB (même bloc que Paramètres › Détection) ─────────── -->
    <div class="ab-tmdb" aria-label="Données de films et séries"><TmdbAttribution /></div>
  </div>
</SettingPage>

<style>

  .ab { width: 100%; display: flex; flex-direction: column; gap: var(--sp-7); }
  .ab-head { display: flex; align-items: center; gap: var(--sp-5); }
  .ab-ico {
    flex: none; display: inline-flex; align-items: center; justify-content: center; width: 56px; height: 56px;
    border-radius: var(--r-card); background: var(--color-text); color: var(--color-layer-0);
  }
  .ab-ico :global(svg) { width: var(--sp-7); height: var(--sp-7); }
  .ab-rows { display: flex; flex-direction: column; gap: var(--sp-2); }
  .card {
    display: flex;
    flex-direction: column;
    gap: var(--sp-4);
    padding: var(--sp-4) var(--sp-5);
    background: var(--color-layer-1);
    border: 1px solid var(--color-border);
    border-radius: var(--r-card);
  }
  .card-line { flex-direction: row; display: flex; align-items: center; justify-content: space-between; gap: var(--sp-5); }
  .card > .card-line { padding: 0; }
  .card-text { min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  .card-title { font-size: var(--fs-body-lg); color: var(--color-text); }
  .ab-sec { display: flex; flex-direction: column; gap: var(--sp-4); }
  .ab-h { margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .ab-tmdb { font-size: var(--fs-xs); color: var(--color-subtext); }

  .app-name {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--fs-display);
    font-weight: 600;
    color: var(--color-text);
  }
  .version-badge {
    font-variant-numeric: tabular-nums;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }

  .meta {
    margin: 0;
    display: flex;
    flex-direction: column;
    background: var(--color-layer-1);
    border: 1px solid var(--color-border);
    border-radius: var(--r-card);
  }
  .meta-row {
    display: flex;
    align-items: center;
    gap: var(--sp-5);
    min-height: var(--ctl-h-lg);
    padding: 0 var(--sp-5);
    font-size: var(--fs-body-lg);
  }
  .meta-row + .meta-row { border-top: 1px solid var(--row-line); }
  .meta-row dt {
    width: 14rem;
    color: var(--color-text);
  }
  .meta-row dd { font-size: var(--fs-xs); }
  .meta-row dd {
    margin: 0;
    color: var(--color-text);
    font-variant-numeric: tabular-nums;
  }

  .checked {
    font-variant-numeric: tabular-nums;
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
    border-radius: var(--radius-full);
    background: var(--color-track);
    overflow: hidden;
  }
  .progress-bar {
    height: 100%;
    border-radius: inherit;
    background: var(--color-accent-fill);
    box-shadow: var(--sh-fill-edge);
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
