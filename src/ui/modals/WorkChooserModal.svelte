<!--
  WorkChooserModal — fenêtre « Choisir l'œuvre » : recherche TMDB par titre, identifiant ou lien, fiches proches à gauche,
  détails à droite, au format des grandes fenêtres. Ouverte par l'inspecteur (onglet Détection) et le menu d'un fichier ; une seule instance, dans la page.
  Rien n'est appliqué avant « Valider ». Plusieurs œuvres dans la sélection : l'une après l'autre, « Passer » laisse telle quelle.
  Clavier : ↑ ↓ changent de fiche depuis le champ, Entrée valide, Échap ferme.
-->
<script lang="ts">
  import { Button, EmptyState, Field, Modal, Segmented } from "#components/base";
  import WorkOptions from "#components/inspector/WorkOptions.svelte";
  import ReleasePoster from "#components/releases/ReleasePoster.svelte";
  import { openTmdbPage } from "#lib/inspector/detectionActions";
  import { tmdbUrl } from "#lib/inspector/detectionView";
  import { filesLabel, workFacts, workKey, workLength } from "#lib/inspector/workChoice";
  import { workChooser as c } from "#lib/inspector/workChooser.svelte";

  const TYPES = [{ id: "all", label: "Tout" }, { id: "tv", label: "Séries" }, { id: "movie", label: "Films" }] as const;

  const d = $derived(c.details);
  const url = $derived(d ? tmdbUrl(d.remote) : null);
  const others = $derived((c.work?.paths.length ?? 1) - 1);
  const targets = $derived(c.forAll ? c.remaining.length : others + 1);
  const same = $derived(!!d && !c.forAll && workKey(d.remote) === c.work?.current);

  let detailEl = $state<HTMLElement | null>(null);
  $effect(() => {
    void c.selected;
    detailEl?.scrollTo({ top: 0 });
  });

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "Enter") { e.preventDefault(); c.submit(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); c.move(e.key === "ArrowDown" ? 1 : -1); }
  }
</script>

{#if c.work}
  <Modal
    title="Choisir l'œuvre" subtitle="{c.work.filename}{others > 0 ? ` et ${others} autre${others > 1 ? 's' : ''}` : ''}"
    width={1000} height={620} lead dim flush busy={c.applying} initialFocus="[data-work-query]" onclose={() => c.close()}
  >
    {#snippet headerActions()}
      {#if c.count > 1}<span class="wc-step">Œuvre {c.index + 1} sur {c.count}</span>{/if}
    {/snippet}

    <div class="wc-search">
      <Field
        class="wc-field" data-work-query aria-label="Titre, identifiant ou lien TMDB" placeholder="Titre, identifiant ou lien TMDB"
        autocomplete="off" spellcheck={false} value={c.query}
        oninput={(e: Event & { currentTarget: HTMLInputElement }) => c.typeText(e.currentTarget.value)} {onkeydown}
      />
      <Segmented label="Type d'œuvre" options={TYPES} value={c.type ?? "all"} onchange={(t) => c.setType(t === "all" ? null : t)} />
    </div>

    <div class="wc-cols" aria-busy={c.searching}>
      <div class="wc-list" class:wc-list--old={c.searching}>
        {#if c.results.length > 0}
          <p class="wc-count">{c.results.length > 1 ? `${c.results.length} fiches proches` : "1 fiche proche"}</p>
          <WorkOptions framed options={c.results} selected={c.selected} current={c.work.current} nearest={c.results.length > 1 ? c.results[0]! : null} onpick={(p) => c.pick(p)} />
        {:else if c.searching}
          <EmptyState title="Recherche sur TMDB…" busy delay={200} />
        {:else if c.error}
          <p class="wc-note" role="alert">{c.error}</p>
        {:else if c.query.trim()}
          <p class="wc-note" role="status">Aucun résultat. Essayez un titre plus court, le titre original, ou collez le lien de la fiche TMDB.</p>
        {:else}
          <p class="wc-note">Saisissez un titre à chercher.</p>
        {/if}
      </div>
      <div class="wc-detail" bind:this={detailEl}>
        {#if d}
          {@const length = workLength(d)}
          <div class="wc-head">
            <ReleasePoster title={d.remote.title} poster={d.poster_url ?? undefined} />
            <div class="wc-id select-text">
              <h2>{d.remote.title || d.original_title}</h2>
              <p>{workFacts(d)}</p>
              {#if length}<p>{length}</p>{/if}
              {#if d.genres?.length}<p>{d.genres.join(", ")}</p>{/if}
              {#if d.original_title && d.original_title !== d.remote.title}<p>Titre original : {d.original_title}</p>{/if}
              {#if url}<Button class="wc-link" onclick={() => void openTmdbPage(url)}>Voir sur TMDB</Button>{/if}
            </div>
          </div>
          <p class="wc-overview select-text">{d.overview || "Pas de résumé en français."}</p>
        {/if}
      </div>
    </div>

    {#snippet footer()}
      {#if c.error && c.results.length > 0}
        <span class="wc-foot" role="alert">{c.error}</span>
      {:else if c.count - c.index > 1}
        <label class="wc-foot wc-all"><input type="checkbox" bind:checked={c.forAll} />La même œuvre pour les {c.remaining.length} fichiers restants</label>
      {:else}
        <span class="wc-foot">Rien ne change avant votre validation.</span>
      {/if}
      <div class="wc-actions">
        <Button variant="ghost" disabled={c.applying} onclick={() => c.close()}>Annuler</Button>
        {#if c.count > 1 && !c.forAll}<Button disabled={c.applying} onclick={() => c.skip()}>Passer</Button>{/if}
        <Button variant="primary" busy={c.applying} disabled={!c.selected || c.searching || c.applying} onclick={() => void c.validate()}>
          {same ? "Garder cette œuvre" : `Valider pour ${filesLabel(targets)}`}
        </Button>
      </div>
    {/snippet}
  </Modal>
{/if}

<style>
  .wc-step { flex: none; padding: var(--sp-1) var(--sp-4); border: 1px solid var(--color-border2); border-radius: var(--r-ctl); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .wc-search { flex: none; display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-5) var(--sp-7); border-bottom: 1px solid var(--color-border); }
  .wc-search :global(.wc-field) { flex: 1; min-width: 0; }
  .wc-cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 24rem; }
  .wc-list { min-width: 0; padding: var(--sp-5) var(--sp-7) var(--sp-6); overflow-y: auto; transition: opacity calc(0.12s * var(--motion-scale, 1)) ease-out; }
  /* Résultats de la recherche précédente, le temps que la nouvelle arrive. */
  .wc-list--old { opacity: 0.6; }
  .wc-count { margin: 0 0 var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .wc-detail { min-width: 0; overflow-y: auto; padding: var(--sp-6); background: var(--color-layer-2); border-left: 1px solid var(--color-border); }
  .wc-head { --poster-w: 120px; --poster-h: 180px; display: grid; grid-template-columns: var(--poster-w) minmax(0, 1fr); gap: var(--sp-6); }
  .wc-id { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-2); }
  .wc-id h2 { margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; color: var(--color-text); }
  .wc-id p { margin: 0; font-size: var(--fs-sm); line-height: 1.42; color: var(--color-subtext); }
  .wc-id :global(.btn.wc-link) { margin-top: var(--sp-3); }
  .wc-overview { margin: var(--sp-6) 0 0; padding-top: var(--sp-6); border-top: 1px solid var(--color-border); font-size: var(--fs-sm); line-height: 1.5; color: var(--color-text); }
  .wc-note { margin: 0; font-size: var(--fs-sm); line-height: 1.42; color: var(--color-subtext); }
  .wc-foot { min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .wc-all { display: flex; align-items: center; gap: var(--sp-4); }
  .wc-actions { flex: none; display: flex; align-items: center; gap: var(--sp-4); }
</style>
