<!--
  AnalyseTab — onglet « Analyse » de l'inspecteur (Avancé), lecture seule, un fichier.
  Comment le fichier a été compris, de haut en bas :
   1. Découpage du nom : le nom en blocs (valeur + ce qu'elle est devenue ; mots non retenus estompés), puis le tableau
      des champs extraits (Titre, Année, Saison / Épisode…). Une valeur normalisée par l'analyse et absente telle quelle
      du nom a sa ligne, sans bloc.
   2. Recherche TMDB : titre envoyé, son origine (nom ou dossier parent), état de la requête, réponse, œuvre reconnue.
   3. Raisons de la détection du type.
   4. Métadonnées de la source : tags du conteneur, puis langue / région / titre de chaque piste (pièces jointes comptées).
  Le découpage est fait par le Rust ; les blocs sont retrouvés dans le nom par #lib/inspector/analysisModel (pur, testé).
  Plusieurs fichiers ou aucun : message (l'analyse est propre à un fichier).
-->
<script lang="ts">
  import { EmptyState } from "#components/base";
  import ConfigSection from "./ConfigSection.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import { detectionView, requestView } from "#lib/inspector/detectionView";
  import { containerTags, lookupOrigin, nameBreakdown, NAME_FIELD_LABELS } from "#lib/inspector/analysisModel";
  import { langName } from "#lib/stores/naming";

  const file = $derived.by(() => {
    if (inspector.targets.length !== 1) return null;
    return encoder.files.find((f) => f.path === inspector.targets[0]) ?? null;
  });
  const analysed = $derived(!!file && file.status !== "pending" && file.status !== "analysing");
  const name = $derived(file ? nameBreakdown(file.filename, file.cleaned) : null);
  const det = $derived(file && analysed ? detectionView(file, detectionSettings.active) : null);
  const req = $derived(file && analysed ? requestView(file, detectionSettings.active, encoder.isKindPending(file.path)) : null);
  const origin = $derived(file ? lookupOrigin(file) : null);
  const tags = $derived(containerTags(file?.format_tags));
  // Pistes lues (vidéo, audio, sous-titres) ; les pièces jointes (polices des sous-titres ASS…) sont seulement comptées.
  const MEDIA = new Set(["video", "audio", "subtitle"]);
  const tracks = $derived(file ? file.streams.filter((s) => MEDIA.has(s.codec_type)) : []);
  const otherCount = $derived(file ? file.streams.length - tracks.length : 0);
  const KIND: Record<string, string> = { video: "Vidéo", audio: "Audio", subtitle: "Sous-titres", attachment: "Pièce jointe", data: "Données" };
</script>

{#if !file}
  <EmptyState title={inspector.targets.length > 1 ? "Un fichier à la fois" : "Aucun fichier"}
    description={inspector.targets.length > 1 ? "L'analyse détaille un seul fichier : sélectionnez-en un." : undefined} />
{:else if !analysed || !name}
  <EmptyState title="Analyse en cours…" busy delay={200} />
{:else}
  <ConfigSection title="Découpage du nom" flush>
    <p class="an-stem select-text" title={file.filename}>{name.stem}<span class="an-ext">{file.filename.slice(name.stem.length)}</span></p>
    <ol class="an-blocks" aria-label="Morceaux du nom">
      {#each name.segments as s, i (i)}
        {#if s.kind === "field"}
          <li class="an-blk"><span class="an-val">{s.text}</span><span class="an-role">{NAME_FIELD_LABELS[s.field]}</span></li>
        {:else if s.kind === "ignored"}
          <li class="an-blk an-blk--off"><span class="an-val">{s.text}</span><span class="an-role">Ignoré</span></li>
        {/if}
      {/each}
    </ol>
    <!-- Champs trouvés : une ligne chacun ; champs absents du nom : regroupés sur une seule ligne secondaire. -->
    {#each name.rows.filter((r) => r.value) as r (r.field)}
      <ConfigRow label={r.label}>
        <span class="an-cell select-text">
          <span class="an-v">{r.value}</span>
          {#if !r.located}<span class="an-note" title="Valeur normalisée par l'analyse : elle n'apparaît pas telle quelle dans le nom">normalisée</span>{/if}
        </span>
      </ConfigRow>
    {/each}
    {@const missing = name.rows.filter((r) => !r.value).map((r) => r.label)}
    {#if missing.length > 0}
      <ConfigRow label="Non trouvés" value={missing.join(" · ")} muted title="Champs absents du nom du fichier" />
    {/if}
    <ConfigRow label="Ignorés" value={name.ignored.length > 0 ? name.ignored.join(" · ") : "Aucun"} muted />
    <!-- Deux noms à ne pas confondre : le premier est reconstruit depuis le seul nom source (tags d'origine, jamais utilisé
         pour la sortie), le second est le nom final (Nommage + pistes copiées + préréglage). Le second clôt la section, en texte plein. -->
    {#if file.cleaned?.suggested}
      <ConfigRow label="Lu dans la source" value={file.cleaned.suggested} muted
        title="Nom reconstruit depuis le nom source seul, avant pistes et préréglage. Le fichier encodé prend le nom de sortie." />
    {/if}
    <ConfigRow label="Nom de sortie" value={file.output_name ? file.output_name + file.output_ext : "—"} muted={!file.output_name}
      title="Nom final : Nommage, pistes copiées et préréglage." />
  </ConfigSection>

  <ConfigSection title="Recherche TMDB" flush>
    <ConfigRow label="Titre cherché" value={req?.sent ?? "—"} muted={!req?.sent} />
    {#if origin}<ConfigRow label="Origine" value={origin.origin} muted />{/if}
    {#if req}
      <ConfigRow label="Requête" value={req.statusLabel} muted={req.state !== "answered" && req.state !== "pending"} />
      {#if req.answer}<ConfigRow label="Réponse" value={req.answer} />{/if}
    {/if}
    {#if det}
      <ConfigRow label="Œuvre"
        value={det.work ? `${det.work.title}${det.work.year ? ` (${det.work.year})` : ""} · ${det.work.kindLabel}${det.work.id ? ` · TMDB #${det.work.id}` : ""}` : "Aucune œuvre reconnue"}
        muted={!det.work} />
      <ConfigRow label="Type retenu" value={`${det.typeLabel} · ${det.sourceLabel}${det.confidenceLabel ? ` · ${det.confidenceLabel}` : ""}`} />
    {/if}
  </ConfigSection>

  {#if det && det.reasons.length > 0}
    <ConfigSection title="Raisons de la détection" flush>
      <ul class="an-list select-text">
        {#each det.reasons as reason, i (i)}<li>{reason}</li>{/each}
      </ul>
    </ConfigSection>
  {/if}

  <ConfigSection title="Métadonnées de la source" flush>
    {#each tags as t (t.key)}
      <ConfigRow label={t.key} value={t.value} />
    {:else}
      <ConfigRow label="Conteneur" value="Aucun tag global" muted />
    {/each}
    <div class="an-head" aria-hidden="true"><span>#</span><span>Type</span><span>Langue</span><span>Région</span><span>Titre</span></div>
    <ul class="an-tracks" aria-label="Métadonnées des pistes">
      {#each tracks as s (s.index)}
        <li class="an-track select-text">
          <span class="an-idx">{s.index}</span>
          <span>{KIND[s.codec_type] ?? s.codec_type} <span class="an-dim">{s.codec_name}</span></span>
          <span title={s.language}>{s.language && s.language !== "und" ? langName(s.language) : "—"}</span>
          <span>{s.region || "—"}</span>
          <span class="an-title" title={s.title ?? ""}>{s.title || "—"}</span>
        </li>
      {/each}
    </ul>
    {#if otherCount > 0}
      <ConfigRow label="Autres flux" value={`${otherCount} pièce${otherCount > 1 ? "s" : ""} jointe${otherCount > 1 ? "s" : ""} ou flux de données (polices des sous-titres…)`} muted />
    {/if}
  </ConfigSection>
{/if}

<style>
  .an-stem {
    margin: 0; padding: var(--sp-3) var(--sp-5) 0; font-family: var(--font-mono); font-size: var(--fs-xs);
    color: var(--color-text); overflow-wrap: anywhere;
  }
  .an-ext { color: var(--color-subtext2); }
  /* Blocs : même grammaire que « Structure du nom » (valeur, puis son rôle en dessous). */
  .an-blocks { list-style: none; margin: 0; padding: var(--sp-3) var(--sp-5) var(--sp-4); display: flex; flex-wrap: wrap; gap: var(--sp-2); }
  .an-blk {
    display: inline-flex; flex-direction: column; gap: 1px; min-width: 0; max-width: 100%;
    padding: var(--sp-1) var(--sp-3); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
    background: var(--color-layer-2);
  }
  .an-val { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-text); overflow-wrap: anywhere; }
  .an-role { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .an-blk--off { background: transparent; border-style: dashed; }
  .an-blk--off .an-val { color: var(--color-subtext2); }
  .an-cell { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-3); min-width: 0; }
  .an-v { font-size: var(--fs-sm); color: var(--color-text); overflow-wrap: anywhere; }
  .an-note { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .an-list { margin: 0; padding: var(--sp-3) var(--sp-5); list-style: none; display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--color-subtext); }
  .an-list li { overflow-wrap: anywhere; }
  .an-head, .an-track {
    display: grid; grid-template-columns: 24px minmax(0, 1.2fr) minmax(0, 1fr) 48px minmax(0, 1.6fr);
    align-items: baseline; gap: var(--sp-4); padding: 0 var(--sp-5);
  }
  .an-head { padding-top: var(--sp-4); padding-bottom: var(--sp-2); border-bottom: 1px solid var(--color-border); font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .an-tracks { list-style: none; margin: 0; padding: 0; }
  .an-track { padding-top: var(--sp-2); padding-bottom: var(--sp-2); border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); color: var(--color-text); }
  .an-track:last-child { border-bottom-color: transparent; }
  .an-idx { text-align: right; color: var(--color-subtext2); font-variant-numeric: tabular-nums; }
  .an-dim { color: var(--color-subtext2); }
  .an-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
