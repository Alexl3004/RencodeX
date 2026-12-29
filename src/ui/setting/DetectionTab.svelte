<!-- DetectionTab.svelte — Paramètres › Détection : quatre chiffres clés cliquables (StatStrip), chacun ouvre ses réglages en
     pleine largeur : activation, clé API, recherches gardées (cache), requêtes de la session et rapport.
     Pas de barre « Enregistrer » : les interrupteurs s'appliquent tout de suite, la clé s'enregistre par son bouton.
     Les retours d'action vont dans le journal ; le résultat du test remplace la ligne d'aide sous la clé. -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { Button, EmptyState, Field, SettingPage, SettingRow, StatStrip, Switch, type StatCell } from "#components/base";
  import TmdbAttribution from "./TmdbAttribution.svelte";
  import { detectionSettings as d } from "#lib/stores/prefs/detectionSettings.svelte";
  import { formatCacheSize, formatCount, formatTtl } from "#lib/stores/prefs/detectionModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { reportMarkdown } from "#lib/inspector/detectionReport";
  import { detectionCell, type DetectionCell } from "#lib/ui/settingCells";
  import { detectionHistory } from "#lib/stores/prefs/detectionHistory.svelte";
  import { COMMAND_LABELS, ORIGIN_LABELS, OUTCOME_LABELS, formatHistoryTime, formatTitle, summarizeHistory, type HistoryEntry } from "#lib/stores/prefs/detectionHistory";

  const KEY_ID = "detection-tmdb-key";

  let cell = $state<DetectionCell>("on");
  let picked = false;
  const open = (id: DetectionCell) => { picked = true; cell = id; };
  // Réglage choisi dans la palette, la recherche ou le menu : ouvre sa case avant que l'espace n'y défile.
  $effect(() => {
    const p = windows.pendingAnchor;
    const id = p?.id === "settings-detection" ? detectionCell(p.anchor) : null;
    if (id) untrack(() => open(id));
  });

  onMount(() => {
    // Clé absente : la page s'ouvre sur ce qui reste à faire.
    void d.load().then(() => { if (!picked && !d.hasKey) cell = "key"; });
    void d.refreshStats();
  });

  // Rapport de mesure (docs/dev/mesure-detection.md) : copie le tableau des fichiers de la liste.
  let reportCopied = $state(false);
  async function copyReport() {
    try {
      await navigator.clipboard.writeText(reportMarkdown(encoder.files, d.active));
      reportCopied = true;
      encoder.log(`Rapport de détection copié (${encoder.files.length} fichier${encoder.files.length > 1 ? "s" : ""})`, "success");
    } catch (e) {
      reportCopied = false;
      encoder.log(`Copie du rapport de détection impossible : ${e}`, "warn");
    }
  }

  const history = $derived(detectionHistory.entries);
  const kept = $derived(d.stats?.entries ?? 0);
  const cells = $derived.by((): StatCell<DetectionCell>[] => [
    {
      id: "on", label: "Détection",
      ...(d.active ? { value: "Active", detail: "Avec la base TMDB", tone: "ok" as const }
        : d.enabled ? { value: "En attente", detail: "Il manque la clé TMDB", tone: "warn" as const }
        : { value: "Désactivée", detail: "Nom et pistes seulement", tone: "off" as const }),
    },
    {
      id: "key", label: "Clé TMDB", value: d.hasKey ? "Enregistrée" : "À ajouter",
      detail: d.hasKey ? "Chiffrée sur ce PC" : "Gratuite, sur themoviedb.org", tone: d.hasKey ? "ok" : d.enabled ? "warn" : "off",
    },
    {
      id: "cache", label: "Recherches gardées", value: d.stats ? formatCount(kept) : "—",
      detail: d.stats && kept > 0 ? `${formatCacheSize(d.stats.size_bytes)}, utilisables hors ligne` : "Rien à relire hors ligne", tone: kept > 0 ? "ok" : "off",
    },
    { id: "history", label: "Requêtes", value: String(history.length), detail: "Depuis l'ouverture de l'app", tone: history.length ? "ok" : "off" },
  ]);

  const keyLine = $derived(
    d.testResult ? { text: d.testResult.message, tone: d.testResult.ok ? "ok" : "error" }
    : d.enabled && !d.hasKey ? { text: "La détection attend cette clé. Compte gratuit sur themoviedb.org, puis Paramètres › API.", tone: "warn" }
    : { text: "Compte gratuit sur themoviedb.org, puis Paramètres › API. Chiffrée par Windows, jamais exportée.", tone: "" },
  );
  /** Ce que TMDB a répondu : l'œuvre, ou pourquoi il n'y en a pas. */
  const found = (e: HistoryEntry) => (e.matched ? (e.outcome === "close" ? `${e.matched}, proche` : e.matched) : e.message ? `${OUTCOME_LABELS[e.outcome]} : ${e.message}` : OUTCOME_LABELS[e.outcome]);
</script>

<SettingPage title="Détection" heading description="Reconnaît films, séries et animés avec la base TMDB pour choisir le bon modèle de nom.">
  <StatStrip items={cells} label="Détection" value={cell} onpick={open}>
    {#if cell === "on"}
      <SettingRow title="Reconnaître les titres avec TMDB" description="Seuls le titre nettoyé et l'année sont envoyés. Jamais le chemin, le contenu ni votre nom.">
        <Switch checked={d.enabled} label="Reconnaître les titres avec TMDB" disabled={!d.loaded || d.saving} onchange={(v) => d.setEnabled(v)} />
      </SettingRow>
      <SettingRow title="Utiliser les recherches gardées même si la détection est désactivée" description="Les titres déjà trouvés restent reconnus, sans Internet.">
        <Switch checked={d.useCacheWhenDisabled} label="Utiliser les recherches gardées même si la détection est désactivée" disabled={!d.loaded || d.saving} onchange={(v) => d.setUseCacheWhenDisabled(v)} />
      </SettingRow>
    {:else if cell === "key"}
      <div class="key">
        <label for={KEY_ID}>Clé API TMDB (v3)</label>
        <div class="key-line">
          <Field id={KEY_ID} type="password" mono autocomplete="off" spellcheck={false} placeholder="Collez votre clé" bind:value={d.keyDraft} disabled={!d.loaded}
            onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter" && d.keyDirty) void d.saveKey(); }} />
          <Button variant="secondary" busy={d.testing} disabled={d.keyDraft.trim() === "" && !d.hasKey} onclick={() => d.testConnection()}>Tester</Button>
          <Button variant="primary" disabled={!d.keyDirty || d.saving} onclick={() => d.saveKey()}>Enregistrer</Button>
          <Button variant="danger" disabled={!d.hasKey || d.saving} onclick={() => d.removeKey()}>Supprimer</Button>
        </div>
        <p class={["line", keyLine.tone && `line--${keyLine.tone}`]} role="status" title={keyLine.text}>{keyLine.text}</p>
      </div>
    {:else if cell === "cache"}
      <SettingRow title="Vider les recherches gardées" description="Conservées {formatTtl(d.config)}. Les fichiers déjà reconnus gardent leur type.">
        <Button variant="secondary" disabled={d.clearing || kept === 0} onclick={() => d.clearCache()}>Vider</Button>
      </SettingRow>
      {#if d.statsError}<p class="line line--warn" role="status" title={d.statsError}>{d.statsError}</p>{/if}
    {:else}
      <SettingRow title={summarizeHistory(history)} description="Les 100 dernières, effacées à la fermeture. Le rapport liste vos fichiers et le type trouvé, sans leur chemin.">
        <Button variant="secondary" class="det-copy" disabled={encoder.files.length === 0} onclick={copyReport}>{reportCopied ? "Rapport copié" : "Copier le rapport de détection"}</Button>
        <Button variant="secondary" disabled={history.length === 0} onclick={() => detectionHistory.clear()}>Effacer</Button>
      </SettingRow>
      {#if history.length === 0}
        <EmptyState title="Aucune requête" description={d.active ? "Ajoutez des fichiers : chaque titre cherché apparaîtra ici." : "La détection est désactivée ou sans clé : aucune requête ne part."} />
      {:else}
        <table class="hist" aria-label="Requêtes TMDB de la session">
          <thead><tr><th class="hist-time">Heure</th><th>Titre envoyé</th><th class="hist-kind">Demande</th><th class="hist-kind">Réponse de</th><th>Trouvé</th></tr></thead>
          <tbody>
            {#each history as e (e.id)}
              <tr>
                <td class="num">{formatHistoryTime(e.at)}</td>
                <td class="sel">{formatTitle(e)}{e.files > 1 ? ` (${e.files} fichiers)` : ""}</td>
                <td>{COMMAND_LABELS[e.command]}</td>
                <td>{e.origin ? ORIGIN_LABELS[e.origin] : "—"}</td>
                <td class={["sel", (e.outcome === "error" || e.outcome === "unreachable") ? "hist-bad" : !e.matched && "hist-none"]}>{found(e)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
    {/if}
  </StatStrip>
  <TmdbAttribution inline />
</SettingPage>

<style>
  .key { display: grid; gap: var(--sp-2); font-size: var(--fs-body-lg); color: var(--color-text); }
  .key-line { display: flex; align-items: center; gap: var(--sp-4); }
  .key-line :global(input) { flex: 1 1 0; min-width: 0; }
  /* Une seule ligne réservée : aide, avertissement ou résultat du test. */
  .line { margin: 0; min-height: 1.42em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .line--ok { color: var(--color-success); }
  .line--warn { color: var(--color-warning); }
  .line--error { color: var(--color-danger); }
  /* Même largeur avant et après la copie. */
  :global(.btn.det-copy) { min-width: calc(var(--ctl-h-lg) * 5 + var(--sp-7)); }
  .hist { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: var(--fs-sm); color: var(--color-text); }
  .hist th { padding: 0 var(--sp-5) var(--sp-3) 0; text-align: left; font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  .hist td { height: var(--ctl-h-md); padding: var(--sp-3) var(--sp-5) var(--sp-3) 0; border-top: 1px solid var(--color-border); overflow-wrap: anywhere; }
  .hist .hist-time { width: 12%; }
  .hist .hist-kind { width: 15%; }
  .num { font-variant-numeric: tabular-nums; }
  .sel { user-select: text; }
  .hist .hist-none { color: var(--color-warning); }
  .hist .hist-bad { color: var(--color-danger); }
</style>
