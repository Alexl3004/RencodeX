<!--
  WorkSuggestions — œuvre absente ou incertaine (onglet Détection) : les trois fiches TMDB les plus proches, à valider ici.
  « Plus de résultats… » ouvre la fenêtre « Choisir l'œuvre ». Rien n'est associé avant « Valider ce choix ».
  La recherche part seule : à n'afficher que si la détection est active et le titre lisible.
-->
<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";
  import { Button, EmptyState } from "#components/base";
  import { workChooser } from "#lib/inspector/workChooser.svelte";
  import { workKey, type WorkToChoose } from "#lib/inspector/workChoice";
  import type { TmdbPreview } from "#lib/stores/files/remoteKind";
  import ConfigSection from "./ConfigSection.svelte";
  import WorkOptions from "./WorkOptions.svelte";

  let { work, title, reason, onmore, onignore }: {
    work: WorkToChoose;
    title: string;
    reason: string;
    onmore: () => void;
    onignore: () => void;
  } = $props();

  const SHOWN = 3;
  /** Parcourir la file fichier par fichier ne lance pas une recherche à chaque ligne. */
  const SETTLE_MS = 300;

  let found = $state.raw<TmdbPreview[] | null>(null);
  let error = $state<string | null>(null);
  let picked = $state.raw<TmdbPreview | null>(null);
  let applying = $state(false);

  // La fiche déjà associée d'abord, puis l'ordre de la recherche.
  const options = $derived([...(found ?? [])].sort((a, b) => Number(workKey(b.remote) === work.current) - Number(workKey(a.remote) === work.current)).slice(0, SHOWN));
  const selected = $derived(picked && options.includes(picked) ? picked : options[0] ?? null);

  // Dépend du titre cherché, pas de l'objet : il est recréé à chaque mise à jour de la file.
  const { query, year } = $derived(work);
  $effect(() => {
    const [q, y] = [query, year];
    let left = false;
    found = null;
    error = null;
    const timer = setTimeout(async () => {
      const r = await workChooser.search(q, y);
      if (left) return;
      found = r.results;
      error = r.error;
    }, SETTLE_MS);
    return () => { left = true; clearTimeout(timer); };
  });

  async function validate() {
    if (!selected || applying) return;
    applying = true;
    const r = await workChooser.applyTo(work.paths, selected);
    applying = false;
    if (!r.ok) error = r.message;
  }
</script>

<div class="ws-banner" role="status">
  <TriangleAlert class="ico ws-ico" aria-hidden="true" />
  <div><strong>{title}</strong><span>{reason}</span></div>
</div>
<ConfigSection title="Œuvres proches" flush>
  {#if error}
    <p class="ws-note" role="alert">{error}</p>
  {:else if found === null}
    <EmptyState title="Recherche sur TMDB…" busy delay={200} />
  {:else if options.length === 0}
    <p class="ws-note">TMDB ne propose rien pour « {query} ». Essayez un titre plus court ou le titre original.</p>
  {:else}
    <WorkOptions {options} {selected} current={work.current} nearest={found[0] ?? null} onpick={(p) => (picked = p)} />
  {/if}
  <div class="ws-actions">
    {#if options.length > 0}<Button variant="primary" busy={applying} disabled={applying} onclick={() => void validate()}>Valider ce choix</Button>{/if}
    <Button onclick={onmore}>{options.length > 0 ? "Plus de résultats…" : "Chercher un autre titre…"}</Button>
    <Button variant="ghost" onclick={onignore}>Ignorer</Button>
  </div>
</ConfigSection>

<style>
  .ws-banner { display: flex; gap: var(--sp-5); margin: var(--sp-6) var(--sp-6) 0; padding: var(--sp-5); border-radius: var(--r-ctl); background: var(--tint-warning); }
  .ws-banner :global(.ws-ico) { flex: none; margin-top: var(--sp-1); color: var(--color-warning); }
  .ws-banner div { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-text); }
  .ws-banner strong { font-size: var(--fs-body-lg); font-weight: 600; }
  .ws-note { margin: 0; padding: var(--sp-3) var(--sp-6); font-size: var(--fs-sm); line-height: 1.42; color: var(--color-subtext); }
  .ws-actions { display: flex; flex-wrap: wrap; gap: var(--sp-4); padding: var(--sp-4) var(--sp-6); }
</style>
