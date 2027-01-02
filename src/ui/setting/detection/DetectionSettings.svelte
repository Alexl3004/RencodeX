<!-- DetectionSettings.svelte — Paramètres › Détection › Réglages : ce que l'app comprend du fichier pris en exemple, puis le compte
     TMDB et les titres déjà trouvés. Les interrupteurs s'appliquent tout de suite, la clé s'enregistre par son bouton. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { Button, EmptyState, Field, Switch } from "#components/base";
  import ServiceFoot from "#components/setting/service/ServiceFoot.svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServiceLine from "#components/setting/service/ServiceLine.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import TmdbAttribution from "#components/setting/TmdbAttribution.svelte";
  import { exampleFile } from "#lib/exampleFile.svelte";
  import { detectionView, requestView } from "#lib/inspector/detectionView";
  import { detectionSettings as d } from "#lib/stores/prefs/detectionSettings.svelte";
  import { formatCacheSize, formatCount } from "#lib/stores/prefs/detectionModel";

  let { keyId, onopen }: { keyId: string; onopen: () => void } = $props();

  onMount(() => { void d.refreshStats(); void d.loadKept(); });

  const file = $derived(exampleFile.file);
  const view = $derived(file && detectionView(file, d.active));
  const sent = $derived(file && requestView(file, d.active, false).sent);
  const origin = $derived(!view ? "" : view.overridden ? "Choisi par vous" : view.source === "remote" ? "Confirmé par TMDB" : "D'après le nom et les pistes");
  const found = $derived(d.kept?.filter((r) => r.found).length);
  const days = (n: number) => `${n} jour${n > 1 ? "s" : ""}`;
</script>

<ServiceGrid cols="stack">
  <ServicePanel title="Le fichier choisi">
    {#if file && view}
      <ServiceLine label="Titre cherché"><b>{sent ?? "Aucun titre lisible dans le nom"}</b></ServiceLine>
      <ServiceLine label="Reconnu comme"><b>{view.typeLabel}</b><small>{origin}</small></ServiceLine>
      <ServiceLine label="Fiche TMDB">
        {#if view.work}<b>{view.work.title}{view.work.year ? ` (${view.work.year})` : ""}</b><small>{view.confidenceLabel ?? ""}</small>
        {:else}<small>{d.active ? (view.unreachable ? "TMDB n'a pas répondu" : "Aucune fiche trouvée") : "Activez la détection pour obtenir le titre officiel et l'affiche"}</small>{/if}
      </ServiceLine>
    {:else}
      <div class="none"><EmptyState variant="zone" title="Aucun fichier dans la file" description="Ajoutez une vidéo pour voir comment elle est reconnue." /></div>
    {/if}
  </ServicePanel>

  <ServiceGrid>
    <ServicePanel title="Compte TMDB" note="Gratuit, sur themoviedb.org, puis Paramètres › API">
      <ServiceRow label="Clé API TMDB" detail={d.hasKey ? "Enregistrée, chiffrée par Windows, jamais exportée" : "À ajouter. Elle sera chiffrée par Windows"} tone={d.loaded && d.enabled && !d.hasKey ? "warn" : undefined} wrap>
        <span class="key"><Field id={keyId} type="password" mono autocomplete="off" spellcheck={false} placeholder="Collez votre clé" aria-label="Clé API TMDB" bind:value={d.keyDraft} disabled={!d.loaded}
          onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter" && d.keyDirty) void d.saveKey(); }} /></span>
        <Button variant="secondary" disabled={!d.keyDirty || d.saving} onclick={() => d.saveKey()}>Enregistrer</Button>
      </ServiceRow>
      <ServiceRow label="Ce qui est envoyé" detail="Jamais le chemin ni le contenu"><b>Titre et année</b></ServiceRow>
      <ServiceFoot>
        <div class="att"><TmdbAttribution inline /></div>
        <Button variant="danger" disabled={!d.hasKey || d.saving} onclick={() => d.removeKey()}>Supprimer la clé</Button>
      </ServiceFoot>
    </ServicePanel>

    <ServicePanel title="Titres déjà trouvés" note="Évite de redemander la même chose à TMDB">
      <ServiceRow label="Œuvres trouvées" detail="Gardées {days(d.ttlFoundDays)}"><b>{found === undefined ? "—" : formatCount(found)}</b></ServiceRow>
      <ServiceRow label="Rien trouvé" detail="Redemandé après {days(d.ttlMissDays)}"><b>{found === undefined || !d.kept ? "—" : formatCount(d.kept.length - found)}</b></ServiceRow>
      <ServiceRow label="S'en servir même détection coupée" detail="Les titres déjà trouvés restent reconnus" wrap>
        <Switch checked={d.useCacheWhenDisabled} label="Utiliser les titres déjà trouvés même si la détection est coupée" disabled={!d.loaded || d.saving} onchange={(v) => d.setUseCacheWhenDisabled(v)} />
      </ServiceRow>
      <ServiceFoot note={d.statsError ?? (d.stats ? `${formatCacheSize(d.stats.size_bytes)} sur ce PC, lisibles sans Internet` : "Lisibles sans Internet")} tone={d.statsError ? "warn" : undefined}>
        <Button variant="secondary" onclick={onopen}>Voir les recherches</Button>
      </ServiceFoot>
    </ServicePanel>
  </ServiceGrid>
</ServiceGrid>

<style>
  b { font-weight: 600; font-variant-numeric: tabular-nums; }
  small { font-size: var(--fs-xs); color: var(--color-subtext); }
  .key { flex: 0 1 calc(var(--ctl-h-lg) * 5); min-width: 0; }
  .key :global(.ctl-input) { width: 100%; }
  .att { flex: 1 1 calc(var(--ctl-h-lg) * 4); min-width: 0; }
  /* Même hauteur que les trois lignes. */
  .none { display: flex; min-height: calc(var(--ctl-h-lg) * 3); }
  /* Fenêtre étroite : le champ se réduit, le libellé reste lisible. */
  @container win (max-width: 1000px) { .key { flex-basis: calc(var(--ctl-h-lg) * 3.5); } }
</style>
