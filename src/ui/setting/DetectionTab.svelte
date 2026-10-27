<!-- DetectionTab.svelte — Paramètres › Détection, 2 onglets : Réglages (activation, clé API, cache, mesure, attribution) · Historique des requêtes.
     Pas de barre « Sauvegarder » : l'interrupteur s'applique tout de suite, la clé s'enregistre par son bouton.
     Les retours d'action vont dans le journal ; le résultat du test de connexion reste affiché sous la clé. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { Button, EmptyState, Field, Note, SettingGroup, SettingRow, Switch, TabView } from "#components/base";
  import { WINDOW_TABS } from "#lib/ui/windowTabs";
  import TmdbAttribution from "./TmdbAttribution.svelte";
  import { detectionSettings as d } from "#lib/stores/prefs/detectionSettings.svelte";
  import { activationStatus, formatCacheSize, formatEntries, formatTtl } from "#lib/stores/prefs/detectionModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { reportMarkdown } from "#lib/inspector/detectionReport";
  import { detectionHistory } from "#lib/stores/prefs/detectionHistory.svelte";
  import { COMMAND_LABELS, ORIGIN_LABELS, OUTCOME_LABELS, formatHistoryTime, formatTitle, summarizeHistory } from "#lib/stores/prefs/detectionHistory";

  onMount(() => {
    void d.load();
    void d.refreshStats();
  });

  const KEY_ID = "detection-tmdb-key";

  // Rapport de mesure (docs/dev/mesure-detection.md) : copie le tableau des fichiers de la liste.
  let reportCopied = $state<"idle" | "ok" | "error">("idle");
  async function copyReport() {
    try {
      await navigator.clipboard.writeText(reportMarkdown(encoder.files, d.active));
      reportCopied = "ok";
      encoder.log(`Rapport de détection copié (${encoder.files.length} fichier${encoder.files.length > 1 ? "s" : ""})`, "success");
    } catch (e) {
      reportCopied = "error";
      encoder.log(`Copie du rapport de détection impossible : ${e}`, "warn");
    }
  }
</script>

{#snippet tabSettings()}
  <SettingGroup title="Activation">
    <SettingRow
      title="Détecter le type de contenu avec la base TMDB"
      description={activationStatus(d.config)}
    >
      <Switch
        checked={d.enabled}
        label="Détecter le type de contenu avec la base TMDB"
        disabled={!d.loaded || d.saving}
        onchange={(v) => d.setEnabled(v)}
      />
    </SettingRow>
    <SettingRow
      title="Utiliser le cache même si la détection est désactivée"
      description="Les séries et films déjà identifiés (présents dans le cache) sont reconnus à l'ouverture d'un nouveau fichier, sans aucun accès réseau. Les titres jamais identifiés restent sans verdict."
    >
      <Switch
        checked={d.useCacheWhenDisabled}
        label="Utiliser le cache même si la détection est désactivée"
        disabled={!d.loaded || d.saving}
        onchange={(v) => d.setUseCacheWhenDisabled(v)}
      />
    </SettingRow>
    <SettingRow
      title="Données envoyées"
      description="Seul le titre nettoyé du fichier (et son année, si elle est connue) est envoyé à TMDB. Ni le chemin, ni le contenu, ni le nom d'utilisateur."
    />
  </SettingGroup>

  <SettingGroup title="Clé API TMDB">
    <SettingRow
      title="Clé API (v3)"
      for={KEY_ID}
      stacked
      description="Gratuite : compte sur themoviedb.org, puis Paramètres › API. Chiffrée avec Windows (DPAPI) sur ce PC, jamais exportée ni journalisée."
    >
      <div class="key-line">
        <Field
          id={KEY_ID}
          type="password"
          mono
          autocomplete="off"
          spellcheck={false}
          placeholder="Clé API TMDB"
          bind:value={d.keyDraft}
          disabled={!d.loaded}
          onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter" && d.keyDirty) void d.saveKey(); }}
        />
        <Button variant="primary" disabled={!d.keyDirty || d.saving} onclick={() => d.saveKey()}>Enregistrer</Button>
        <Button variant="secondary" disabled={d.testing || (d.keyDraft.trim() === "" && !d.hasKey)} onclick={() => d.testConnection()}>
          {d.testing ? "Test en cours…" : "Tester"}
        </Button>
        <Button variant="ghost" disabled={!d.hasKey || d.saving} onclick={() => d.removeKey()}>Supprimer</Button>
      </div>
      {#snippet below()}
        {#if d.testResult}
          <p class="test-result" class:test-result--error={!d.testResult.ok} role="status">{d.testResult.message}</p>
        {/if}
      {/snippet}
    </SettingRow>
    {#if d.enabled && !d.hasKey}
      <Note tone="warn">La détection est activée mais aucune clé n'est enregistrée : aucune requête ne part tant que la clé n'est pas saisie.</Note>
    {/if}
  </SettingGroup>

  <SettingGroup title="Cache">
    <SettingRow title="Entrées en cache" description="Une entrée = une recherche déjà faite (titre + type). Servie hors ligne tant qu'elle n'est pas trop ancienne.">
      <span class="value">{d.stats ? formatEntries(d.stats.entries) : "—"}</span>
    </SettingRow>
    <SettingRow title="Taille">
      <span class="value">{d.stats ? formatCacheSize(d.stats.size_bytes) : "—"}</span>
    </SettingRow>
    <SettingRow title="Durée de conservation">
      <span class="value">{formatTtl(d.config)}</span>
    </SettingRow>
    <SettingRow title="Vider le cache" description="Les fichiers déjà détectés gardent leur type ; seules les prochaines recherches repartent de TMDB.">
      <Button variant="secondary" disabled={d.clearing || (d.stats?.entries ?? 0) === 0} onclick={() => d.clearCache()}>Vider le cache</Button>
    </SettingRow>
    {#if d.statsError}<Note tone="warn">{d.statsError}</Note>{/if}
  </SettingGroup>

  <SettingGroup title="Mesure">
    <SettingRow
      title="Copier le rapport de détection"
      description="Copie un tableau Markdown (nom du fichier, type obtenu, source, confiance) des fichiers actuellement dans la liste, à coller dans docs/dev/mesure-detection.md. Aucun chemin n'est copié."
    >
      <Button variant="secondary" disabled={encoder.files.length === 0} onclick={copyReport}>
        {reportCopied === "ok" ? "Copié" : "Copier le rapport"}
      </Button>
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Attribution" padded>
    <TmdbAttribution />
  </SettingGroup>
{/snippet}

{#snippet tabHistory()}
  <SettingGroup title="Historique des requêtes">
    <SettingRow
      title="Session en cours"
      description="Les requêtes envoyées à TMDB depuis le lancement de l'application (100 dernières). Gardé en mémoire seulement : rien n'est écrit sur le disque. Le titre est le seul élément envoyé, avec l'année."
    >
      <Button variant="secondary" disabled={detectionHistory.entries.length === 0} onclick={() => detectionHistory.clear()}>Effacer l'historique</Button>
    </SettingRow>
    <p class="hist-summary" role="status">{summarizeHistory(detectionHistory.entries)}</p>
    {#if detectionHistory.entries.length === 0}
      <EmptyState title="Aucune requête" description={d.active ? "Ajoutez des fichiers : chaque titre cherché apparaîtra ici." : "La détection est désactivée ou sans clé : aucune requête ne part."} />
    {:else}
      <div class="hist-wrap">
        <table class="hist" aria-label="Requêtes TMDB de la session">
          <thead>
            <tr><th>Heure</th><th>Type</th><th>Titre envoyé</th><th>Résultat</th><th>Origine</th><th>Détail</th></tr>
          </thead>
          <tbody>
            {#each detectionHistory.entries as e (e.id)}
              <tr class:hist-bad={e.outcome === "error" || e.outcome === "unreachable"}>
                <td class="num">{formatHistoryTime(e.at)}</td>
                <td>{COMMAND_LABELS[e.command]}</td>
                <td class="sel">{formatTitle(e)}{e.files > 1 ? ` (${e.files} fichiers)` : ""}</td>
                <td>{OUTCOME_LABELS[e.outcome]}</td>
                <td>{e.origin ? ORIGIN_LABELS[e.origin] : "—"}</td>
                <td class="sel">{e.message ?? e.matched ?? "—"}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </SettingGroup>
{/snippet}

<section class="content-section" data-anchor-root>
  <TabView
    label="Sections de la détection"
    tabs={[
      { ...WINDOW_TABS["settings-detection"][0], content: tabSettings },
      { ...WINDOW_TABS["settings-detection"][1], content: tabHistory },
    ]}
  />
</section>

<style>
  .content-section { padding: var(--win-pad-page, 28px 32px); display: flex; flex-direction: column; gap: var(--win-gap, 24px); }
  .key-line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2, 8px); }
  .key-line :global(input) { flex: 1 1 18rem; min-width: 12rem; }
  .value { font-size: var(--fs-sm); color: var(--color-text); font-variant-numeric: tabular-nums; }
  .test-result { margin: var(--sp-2, 8px) 0 0; font-size: var(--fs-sm); color: var(--color-text); }
  .test-result--error { color: var(--color-danger); }
  .hist-summary { margin: 0; padding: var(--sp-2, 8px) var(--sp-3, 12px); font-size: var(--fs-sm); color: var(--color-text-muted, var(--color-text)); }
  .hist-wrap { overflow-x: auto; }
  .hist { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); color: var(--color-text); }
  .hist th { text-align: left; font-weight: 500; padding: var(--sp-1, 4px) var(--sp-3, 12px); color: var(--color-text-muted, var(--color-text)); white-space: nowrap; }
  .hist td { padding: var(--sp-1, 4px) var(--sp-3, 12px); vertical-align: top; }
  .hist .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .hist .sel { user-select: text; word-break: break-word; }
  .hist-bad td { color: var(--color-danger); }
</style>
