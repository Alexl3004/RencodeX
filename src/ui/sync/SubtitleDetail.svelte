<!--
  SubtitleDetail — colonne de droite de « Rechercher des sous-titres » : ce qu'il faut vérifier sur le sous-titre choisi
  (épisode, cadence, origine, note) et ce qu'on peut en faire avant de l'ajouter. L'afficher ne télécharge rien.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { languageLabel } from "#lib/stores/prefs/opensubtitlesModel";
  import { flagsOf, formatRating, formatUploadDate, type SearchTarget, type SubtitleSearchResult } from "#lib/subtitles/searchModel";
  import { drifts, fpsText, matchLabel, matchOf, releaseName } from "#lib/subtitles/finderModel";

  let { result: r, target, fps, blocked, locked, busy, opening, resumable, remaining, onpreview, onsave }: {
    result: SubtitleSearchResult | null;
    target: SearchTarget;
    /** Cadence de la vidéo. */
    fps: number;
    /** Pourquoi rien ne peut être téléchargé ; `null` = possible. */
    blocked: string | null;
    /** Fichier déjà traité ou en cours : rien ne peut lui être ajouté. */
    locked: boolean;
    /** Ajout en cours. */
    busy: boolean;
    /** L'aperçu se prépare. */
    opening: boolean;
    /** Un calage de ce sous-titre a déjà été commencé. */
    resumable: boolean;
    /** Téléchargements restants aujourd'hui ; `null` = inconnu. */
    remaining: number | null;
    onpreview: () => void;
    onsave: (r: SubtitleSearchResult) => Promise<void>;
  } = $props();

  let saving = $state(false);
  async function save(it: SubtitleSearchResult) {
    saving = true;
    try { await onsave(it); } finally { saving = false; }
  }

  const origin = $derived(r ? [formatUploadDate(r.upload_date), r.uploader_name && `par ${r.uploader_name}`].filter(Boolean).join(", ") : "");
  const flags = $derived(r ? flagsOf(r).filter((f) => f.key !== "moviehash_match").map((f) => f.label).join(", ") : "");
  const match = $derived(r ? matchOf(r, target) : null);
</script>

<aside class="sd" aria-label="Sous-titre choisi">
  <h3>Sous-titre choisi</h3>
  {#if r && match}
    <p class="sd-name">{releaseName(r)}</p>
    <dl>
      <dt>Langue</dt><dd>{languageLabel(r.language)}</dd>
      <dt>Contenu</dt><dd class={match === "file" ? "ok" : match === "check" ? "warn" : undefined}>{matchLabel(match, target)}</dd>
      {#if flags}<dt>Type</dt><dd>{flags}</dd>{/if}
      <dt>Cadence</dt><dd class={drifts(r.fps, fps) ? "warn" : undefined}>{fpsText(r.fps, fps)}</dd>
      {#if origin}<dt>Envoyé le</dt><dd>{origin}</dd>{/if}
      {#if r.votes > 0}<dt>Note</dt><dd>{formatRating(r.ratings, r.votes)}</dd>{/if}
    </dl>
    <Button busy={opening} disabled={locked || !!blocked || busy} title={blocked ?? "Voir le sous-titre sur la vidéo et le caler avant de l'ajouter (compte dans le quota la première fois)"} onclick={onpreview}>
      {resumable ? "Reprendre le calage" : "Prévisualiser et caler…"}
    </Button>
    <Button variant="ghost" busy={saving} disabled={!!blocked || busy} title={blocked ?? "Garder une copie du fichier de sous-titres sur le disque"} onclick={() => void save(r)}>Enregistrer sous…</Button>
  {:else}
    <p class="sd-note">Choisissez un sous-titre dans la liste pour voir sa cadence, son origine et sa note.</p>
  {/if}
  {#if remaining !== null}<p class="sd-quota">Quota du jour : {remaining} téléchargement{remaining > 1 ? "s" : ""} restant{remaining > 1 ? "s" : ""}.</p>{/if}
</aside>

<style>
  .sd { min-width: 0; display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-6); overflow-y: auto; font-size: var(--fs-sm); line-height: 1.42; color: var(--color-text); background: var(--color-layer-2); border-left: 1px solid var(--color-border); }
  .sd > :global(*) { flex: none; }
  h3 { margin: 0; font-size: var(--fs-body); font-weight: 600; }
  p { margin: 0; }
  .sd-name { overflow-wrap: anywhere; user-select: text; }
  dl { display: grid; grid-template-columns: 5rem minmax(0, 1fr); gap: var(--sp-3) var(--sp-4); margin: 0 0 var(--sp-3); user-select: text; }
  dt { color: var(--color-subtext); }
  dd { margin: 0; overflow-wrap: anywhere; }
  .ok { color: var(--color-success); }
  .warn { color: var(--color-warning); }
  .sd-note { color: var(--color-subtext); }
  .sd-quota { margin-top: auto; padding-top: var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
