<!-- DetectionOverview.svelte — Paramètres › Détection, « Vue d'ensemble » : interrupteur et chiffres de la session, clé TMDB,
     dernières requêtes, recherches gardées. Les interrupteurs s'appliquent tout de suite, la clé s'enregistre par son bouton. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { Button, Field, Switch } from "#components/base";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { detectionSettings as d } from "#lib/stores/prefs/detectionSettings.svelte";
  import { formatCacheSize, formatCount } from "#lib/stores/prefs/detectionModel";
  import { detectionHistory } from "#lib/stores/prefs/detectionHistory.svelte";
  import { foundLabel, formatHistoryTime, formatTitle, historyCounts } from "#lib/stores/prefs/detectionHistory";
  import type { DetectionTabId } from "#lib/ui/windowTabs";

  let { keyId, onopen }: { keyId: string; onopen: (tab: DetectionTabId) => void } = $props();

  const SHOWN = 5;
  onMount(() => { void d.refreshStats(); void d.loadKept(); });

  const history = $derived(detectionHistory.entries);
  const counts = $derived(historyCounts(history));
  const found = $derived(d.kept?.filter((r) => r.found).length);
  const days = (n: number) => `${n} jour${n > 1 ? "s" : ""}`;
</script>

<div class="dov">
  <ServicePanel title="Reconnaissance des titres" note="Films, séries et animés, pour choisir le bon modèle de nom">
    {#snippet actions()}
      <Switch checked={d.enabled} label="Reconnaître les titres avec TMDB" disabled={!d.loaded || d.saving} onchange={(v) => d.setEnabled(v)} />
    {/snippet}
    <dl class="dov-figures">
      <div><dt>requête{history.length > 1 ? "s" : ""} depuis l'ouverture</dt><dd>{history.length}</dd></div>
      <div><dt>titre{counts.found > 1 ? "s" : ""} trouvé{counts.found > 1 ? "s" : ""}</dt><dd>{counts.found}</dd></div>
      <div><dt>sans réponse utile</dt><dd>{history.length - counts.found}</dd></div>
    </dl>
    <p class="dov-note">Seuls le titre nettoyé et l'année sont envoyés. Jamais le chemin ni le contenu.</p>
  </ServicePanel>

  <ServicePanel title="Clé TMDB">
    {#snippet actions()}<span class={["dov-side", d.loaded && (d.hasKey ? "ok" : d.enabled && "warn")]}>{!d.loaded ? "" : d.hasKey ? "Enregistrée" : "À ajouter"}</span>{/snippet}
    <div class="dov-key">
      <label for={keyId}>Clé API TMDB (v3)</label>
      <div class="dov-line">
        <Field id={keyId} type="password" mono autocomplete="off" spellcheck={false} placeholder="Collez votre clé" bind:value={d.keyDraft} disabled={!d.loaded}
          onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter" && d.keyDirty) void d.saveKey(); }} />
        <Button variant="primary" disabled={!d.keyDirty || d.saving} onclick={() => d.saveKey()}>Enregistrer</Button>
        <Button variant="danger" class="dov-del" disabled={!d.hasKey || d.saving} onclick={() => d.removeKey()}>Supprimer</Button>
      </div>
      <p class="dov-hint">Compte gratuit sur themoviedb.org, puis Paramètres › API. Chiffrée par Windows, jamais exportée.</p>
    </div>
  </ServicePanel>

  <ServicePanel title="Dernières requêtes">
    {#snippet actions()}<Button variant="ghost" onclick={() => onopen("requests")} aria-label="Voir toutes les requêtes">Tout voir</Button>{/snippet}
    {#each history.slice(0, SHOWN) as e (e.id)}
      <ServiceRow time={formatHistoryTime(e.at).slice(0, 5)} label={formatTitle(e)} detail="{e.files} fichier{e.files > 1 ? 's' : ''}">
        <span class={["dov-side dov-found", e.matched ? "ok" : (e.outcome === "error" || e.outcome === "unreachable") && "ko"]} title={foundLabel(e)}>{foundLabel(e)}</span>
      </ServiceRow>
    {:else}
      <p class="dov-empty">{d.active ? "Aucune requête. Ajoutez des fichiers : chaque titre cherché apparaîtra ici." : "Aucune requête ne part tant que la détection n'est pas active."}</p>
    {/each}
  </ServicePanel>

  <ServicePanel title="Recherches gardées">
    {#snippet actions()}<Button variant="ghost" onclick={() => onopen("kept")} aria-label="Voir la liste des recherches gardées">Voir la liste</Button>{/snippet}
    <ServiceRow label="Œuvres trouvées" detail="Gardées {days(d.ttlFoundDays)}"><b>{found === undefined ? "—" : formatCount(found)}</b></ServiceRow>
    <ServiceRow label="Rien trouvé" detail="Redemandé après {days(d.ttlMissDays)}"><b>{found === undefined || !d.kept ? "—" : formatCount(d.kept.length - found)}</b></ServiceRow>
    <ServiceRow label="Place utilisée" detail={d.statsError ?? "Lisible sans Internet"} tone={d.statsError ? "error" : undefined}><b>{d.stats ? formatCacheSize(d.stats.size_bytes) : "—"}</b></ServiceRow>
    <ServiceRow label="S'en servir même détection désactivée" detail="Les titres déjà trouvés restent reconnus">
      <Switch checked={d.useCacheWhenDisabled} label="Utiliser les recherches gardées même si la détection est désactivée" disabled={!d.loaded || d.saving} onchange={(v) => d.setUseCacheWhenDisabled(v)} />
    </ServiceRow>
  </ServicePanel>
</div>

<style>
  .dov { flex: 1 0 auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: auto 1fr; gap: var(--sp-6); }
  .dov-figures { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-6); margin: var(--sp-4) 0 0; padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  .dov-figures div { display: flex; flex-direction: column-reverse; justify-content: flex-end; min-width: 0; }
  .dov-figures dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .dov-figures dd { margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.35; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .dov-note, .dov-hint { margin: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .dov-note { margin-top: var(--sp-5); }
  .dov-key { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-3); padding-top: var(--sp-5); border-top: 1px solid var(--color-border); font-size: var(--fs-body-lg); color: var(--color-text); }
  .dov-line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); }
  .dov-line :global(.ctl-input) { flex: 1 1 calc(var(--ctl-h-lg) * 4); min-width: 0; }
  /* Texte rouge à même la carte : lisible sur tous les thèmes clairs. */
  .dov-line :global(.btn.dov-del:not(:hover, :active)) { background-color: transparent; border-color: var(--color-border2); }
  .dov-side { flex: none; font-size: var(--fs-sm); color: var(--color-subtext); }
  .dov-found { max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dov-side.ok { color: var(--color-success); }
  .dov-side.warn { color: var(--color-warning); }
  .dov-side.ko { color: var(--color-danger); }
  .dov-empty { margin: 0; padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); font-size: var(--fs-sm); color: var(--color-subtext); }
  b { font-weight: 600; font-variant-numeric: tabular-nums; }
  @container win (max-width: 660px) {
    .dov { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; }
  }
</style>
