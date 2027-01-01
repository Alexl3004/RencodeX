<!-- AboutTab.svelte — Aide › À propos : l'en-tête porte l'état de la mise à jour et ses boutons ; dessous, la version installée et la prise en main. Une mise à jour trouvée ajoute un panneau (progression, nouveautés). -->
<script lang="ts">
  import { onMount } from "svelte";
  import { Download, Info, RefreshCw } from "@lucide/svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { about } from "#lib/stores/app/about.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import ServiceGrid from "./service/ServiceGrid.svelte";
  import ServiceHeader from "./service/ServiceHeader.svelte";
  import ServicePage from "./service/ServicePage.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";
  import ServiceRow from "./service/ServiceRow.svelte";
  import TmdbAttribution from "./TmdbAttribution.svelte";
  import { Button } from "#components/base";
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

  const head = $derived.by(() => {
    const next = about.latestVersion ?? "";
    switch (about.status) {
      case "checking": return { title: "Recherche de mises à jour…", color: "var(--color-subtext2)" };
      case "uptodate": return { title: "RenCodeX est à jour", color: "var(--color-success)" };
      case "available": return { title: `Version ${next} disponible`, color: "var(--color-accent-fill)" };
      case "downloading": return { title: `Téléchargement de la version ${next}…`, color: "var(--color-accent-fill)" };
      case "installing": return { title: "Installation… l'application va redémarrer", color: "var(--color-accent-fill)" };
      case "error": return { title: "Mise à jour non vérifiée", color: "var(--color-danger)" };
      default: return { title: "RenCodeX", color: "var(--color-subtext2)" };
    }
  });
  const detail = $derived([
    `Version ${about.version || "—"} installée`,
    about.status === "available" && published ? `nouvelle version publiée le ${published}` : "",
    about.lastCheckedAt !== null && !checking ? `dernière vérification à ${formatChecked(about.lastCheckedAt)}` : "",
  ].filter(Boolean).join(" · "));
  const alert = $derived(
    about.status === "error" ? { title: "Échec :", text: about.error ?? "", tone: "danger" as const }
    : about.status === "available" && installBlocked ? { title: "Un encodage est en cours :", text: "terminez-le avant d'installer, car l'application redémarre.", tone: "warning" as const }
    : null,
  );
  const update = $derived(downloading || installing || (about.status === "available" && !!about.notes));
</script>

<ServicePage label="À propos">
  {#snippet header()}
    <ServiceHeader title={head.title} {detail} color={head.color} {alert}>
      {#snippet mark()}<Info class="ico" />{/snippet}
      {#snippet actions()}
        <Button variant="secondary" onclick={() => about.checkNow()} disabled={working}><RefreshCw class="ico-sm {checking ? 'spin' : ''}" aria-hidden="true" />Vérifier les mises à jour</Button>
        {#if about.status === "available"}
          <Button variant="primary" onclick={() => about.install()} disabled={installBlocked}><Download class="ico-sm" aria-hidden="true" />Installer v{about.latestVersion} et redémarrer</Button>
        {/if}
      {/snippet}
    </ServiceHeader>
  {/snippet}

  <ServiceGrid cols="stack">
    {#if update}
      <ServicePanel title={downloading || installing ? "Mise à jour" : `Nouveautés de la version ${about.latestVersion}`}>
        {#if downloading || installing}
          <div class="progress" role="progressbar" aria-label="Progression de la mise à jour" aria-valuemin="0" aria-valuemax="100" aria-valuenow={about.progress !== null ? Math.round(about.progress) : undefined}>
            <div class="progress-bar" class:progress-bar--indeterminate={about.progress === null} style:width={about.progress !== null ? `${about.progress}%` : undefined}></div>
          </div>
          {#if about.total}<p class="size">{formatMB(about.downloaded)} / {formatMB(about.total)} Mo</p>{/if}
        {:else}
          <pre class="notes">{about.notes}</pre>
        {/if}
      </ServicePanel>
    {/if}
    <ServiceGrid cols="half">
      <ServicePanel title="Version installée">
        <ServiceRow label="RenCodeX"><span class="val">{about.version || "—"}</span></ServiceRow>
        <ServiceRow label="Encodeur"><span class="val">H.265 ou H.264, NVENC</span></ServiceRow>
        <ServiceRow label="Tauri"><span class="val">{about.tauriVersion ?? "—"}</span></ServiceRow>
        <ServiceRow label="Notes de version" detail={about.version ? `Ce qui a changé dans la ${about.version} et les précédentes` : "Ce qui a changé dans chaque version"}>
          <Button variant="secondary" onclick={() => windows.open({ id: "help-changelog" })}>Lire</Button>
        </ServiceRow>
      </ServicePanel>
      <ServicePanel title="Prise en main">
        <ServiceRow label="Assistant de configuration" detail="Les étapes du premier démarrage">
          <Button variant="secondary" onclick={() => onboarding.reopen()} aria-label="Relancer l'assistant de configuration">Relancer</Button>
        </ServiceRow>
        <ServiceRow label="Visite guidée" wrap detail="L'essentiel en 4 étapes, puis un conseil la première fois que chaque écran s'ouvre">
          <Button variant="secondary" onclick={() => tour.start()} aria-label="Revoir la visite guidée">Revoir</Button>
        </ServiceRow>
        <ServiceRow label="Lexique" detail="Les mots techniques expliqués">
          <Button variant="secondary" onclick={() => windows.open({ id: "help-glossary" })} aria-label="Ouvrir le lexique">Ouvrir</Button>
        </ServiceRow>
        <!-- Réglage déplacé dans Paramètres › Vue d'ensemble : renvoi pour qui le cherche encore ici. -->
        <ServiceRow label="Clic droit de l'Explorateur" detail="Dans la Vue d'ensemble des Paramètres">
          <Button variant="secondary" onclick={() => windows.open({ id: "settings-home", anchor: "Clic droit de l'Explorateur" })}>Ouvrir le réglage</Button>
        </ServiceRow>
      </ServicePanel>
    </ServiceGrid>
  </ServiceGrid>
  <div class="tmdb" aria-label="Données de films et séries"><TmdbAttribution inline /></div>
</ServicePage>

<style>
  .val { font-size: var(--fs-sm); font-variant-numeric: tabular-nums; text-align: right; color: var(--color-text); }
  .tmdb { padding-top: var(--sp-5); }
  .progress { height: 6px; border-radius: var(--radius-full); background: var(--color-track); overflow: hidden; }
  .progress-bar { height: 100%; border-radius: inherit; background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); transition: width calc(0.15s * var(--motion-scale, 1)) linear; }
  .progress-bar--indeterminate { width: 35%; animation: slide 1.1s ease-in-out infinite; }
  @keyframes slide { 0% { transform: translateX(-100%); } 100% { transform: translateX(300%); } }
  .size { margin: var(--sp-4) 0 0; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .notes { max-height: calc(var(--ctl-h-lg) * 5); margin: 0; overflow: auto; font-family: inherit; font-size: var(--fs-sm); line-height: 1.55; white-space: pre-wrap; user-select: text; color: var(--color-text); }
  :global(.spin) { animation: spin 0.9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
