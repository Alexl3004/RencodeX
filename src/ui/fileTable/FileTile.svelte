<!--
  FileTile — tuile de la vue GRILLE de la file (direction Studio). Un <Button> (pas de div cliquable) :
    vignette 16:9 (vraie image, via le store `thumbnails` → commande `generate_thumbnail`, demandée à l'apparition de la
    tuile), nom de sortie sur une ligne, méta « S02E04 · 1080p · 47m » ;
    état : liseré d'accent si sélectionnée / sous le curseur, pastille sombre en haut à droite : le MÊME signal que la
    ligne de liste (pickStatusSignal : erreur, vérification, préréglage manquant, copie conseillée…), sinon gain, ignoré…,
    barre de progression fine en bas de l'image pendant l'encodage.
  Clic, Ctrl/Maj+clic, double-clic, menu contextuel : gestionnaires de FileTable, les MÊMES que pour les lignes.
-->
<script lang="ts">
  import { Captions, CircleCheck, CircleX, ImageOff, TriangleAlert, Volume2 } from "@lucide/svelte";
  import { Button } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { thumbnails } from "#lib/stores/app/thumbnails.svelte";
  import { thumbAt, tileMeta } from "#lib/fileTable/gridModel";
  import { getStatusLabel } from "#lib/fileTable/statusView";
  import { sizeDeltaText } from "#lib/stores/encoding/sizeGuard";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { pickStatusSignal, signalReplacesStatusText } from "#lib/fileTable/rowSignals";
  import { getCodecBadge, getCopyWarning } from "#lib/fileTable/statusView";
  import { summarizeFailure } from "#lib/stores/encoding/errorExplain";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { activeLangs, effectiveLangs } from "#lib/fileTable/langs";
  import { langChips } from "#lib/fileTable/rowSignals";
  import { langSummaryLabel } from "#lib/fileTable/rowModel";

  type Props = {
    file: AppFile;
    isCurrentEncoding: boolean;
    isPending: boolean;
    isFocused: boolean;
    onclick: (e: MouseEvent, file: AppFile) => void;
    ondblclick: (e: MouseEvent, file: AppFile) => void;
    oncontextmenu: (e: MouseEvent, file: AppFile) => void;
  };
  let { file, isCurrentEncoding, isPending, isFocused, onclick, ondblclick, oncontextmenu }: Props = $props();

  const selected = $derived(
    encoder.selectedForEncoding.has(file.path) || encoder.selectedForState.has(file.path) || encoder.selectedForExtraction.has(file.path),
  );
  const thumb = $derived(thumbnails.get(file.path));
  const analysed = $derived(file.status !== "pending" && file.status !== "analysing");
  const meta = $derived(tileMeta(file));
  const name = $derived(file.output_name + file.output_ext);

  // Signal d'alerte : même calcul et même priorité que la ligne de liste (FileListRow).
  const settings = $derived(encoder.settingsFor(file.preset_id));
  const copyWarn = $derived(getCopyWarning(file, settings.videoMode, appearance.codecAlert, settings.videoCodec));
  const presetCell = $derived(filePresetCell(encoder.filePresetState(file), "", null));
  const signal = $derived(
    pickStatusSignal({
      status: file.status,
      failure: file.status === "error" && file.error_msg !== undefined ? summarizeFailure(file.error_msg) : null,
      verify: file.result?.verify,
      presetMissing: presetCell.missing,
      presetMissingMessage: presetCell.title,
      copyWarn,
      codecBadge: getCodecBadge(file, settings),
      trackWarning: null,
    }),
  );
  const shownSignal = $derived(signal && signalReplacesStatusText(file, isCurrentEncoding) ? signal : null);

  /** Pastille d'état : seulement quand il y a quelque chose à dire (un fichier prêt n'en a pas). */
  const badge = $derived.by((): { tone: "danger" | "warn" | "success" | "muted" | "run"; text: string; title?: string } | null => {
    if (isCurrentEncoding && encoder.progress) return { tone: "run", text: `${Math.round(encoder.progress.percent)} %`, title: encoder.paused ? "En pause" : "Encodage en cours" };
    if (shownSignal) return { tone: shownSignal.tone === "danger" ? "danger" : "warn", text: shownSignal.label, title: shownSignal.message };
    if (file.status === "error") return { tone: "danger", text: "Erreur" };
    if (file.status === "done" && file.result) {
      const g = sizeDeltaText(file.result.original_mb, file.result.encoded_mb);
      return { tone: "success", text: g === "—" ? "Terminé" : g };
    }
    if (file.status === "skipped" || file.status === "cancelled") return { tone: "warn", text: getStatusLabel(file.status, false, false) };
    if (file.status === "analysing") return { tone: "muted", text: "Analyse…" };
    if (isPending || file.status === "queued") return { tone: "muted", text: "En file" };
    return null;
  });
  // Langues conservées (audio, sous-titres) : même calcul que les pastilles de la ligne de liste (« fre +2 »).
  function langBadge(type: "audio" | "subtitle") {
    const all = effectiveLangs(file, type, encoder.audioOverrides, encoder.subOverrides);
    const sel = type === "audio" ? (encoder.fileSelAudio.get(file.path) ?? encoder.selAudio) : (encoder.fileSelSubs.get(file.path) ?? encoder.selSubs);
    const overrides = type === "audio" ? encoder.audioOverrides[file.path] : encoder.subOverrides[file.path];
    const kept = activeLangs(file, type, sel, overrides, encoder.trackEdits[file.path]);
    return langChips(all, { excluded: all.filter((l) => !kept.has(l)), capacity: 1, noun: type === "audio" ? "audio" : "sous-titre" });
  }
  const audioB = $derived(analysed ? langBadge("audio") : null);
  const subsB = $derived(analysed ? langBadge("subtitle") : null);

  const percent = $derived(isCurrentEncoding && encoder.progress ? Math.max(0, Math.min(100, encoder.progress.percent)) : null);

  /** Demande la vignette quand la tuile entre à l'écran (fichier analysé) ; annule si elle en sort avant son tour. */
  function visible(node: HTMLElement) {
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (en.isIntersecting) {
          if (analysed) thumbnails.request(file.path, thumbAt(file.duration_secs));
        } else if (thumbnails.get(file.path)?.status === "loading") {
          thumbnails.cancel(file.path);
        }
      }
    }, { rootMargin: "200px" });
    io.observe(node);
    return { destroy: () => io.disconnect() };
  }
</script>

<Button
  variant="ghost"
  class="tile {selected ? 'tile--sel' : ''} {isFocused ? 'tile--focus' : ''} {isCurrentEncoding ? 'tile--run' : ''} {isCurrentEncoding && encoder.paused ? 'tile--paused' : ''} {copyWarn?.tint ? 'tile--warn' : ''} {badge && badge.tone !== 'muted' && badge.tone !== 'run' ? `tile--tone-${badge.tone}` : ''}"
  data-file-path={file.path}
  aria-pressed={selected}
  title={name}
  onclick={(e) => onclick(e, file)}
  ondblclick={(e) => ondblclick(e, file)}
  oncontextmenu={(e) => oncontextmenu(e, file)}
>
  <span class="tile-img" use:visible>
    {#if thumb?.status === "ok"}
      <img src={thumb.src} alt="" draggable="false" />
    {:else if thumb?.status === "error"}
      <ImageOff class="tile-ph" aria-hidden="true" />
    {:else if thumb?.status === "loading"}
      <Loader size={16} stroke={2} color="var(--color-subtext)" />
    {/if}
    {#if badge}
      <span class="tile-badge tile-badge--{badge.tone}" title={badge.title}>
        {#if badge.tone === "danger"}<CircleX class="ico-sm" aria-hidden="true" />{:else if badge.tone === "warn"}<TriangleAlert class="ico-sm" aria-hidden="true" />{:else if badge.tone === "success"}<CircleCheck class="ico-sm" aria-hidden="true" />{/if}
        {badge.text}
      </span>
    {/if}
    {#if percent !== null}
      <span class="tile-prog" role="progressbar" aria-label="Encodage" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(percent)}>
        <span class="tile-prog-fill" style:width="{percent}%"></span>
      </span>
    {/if}
  </span>
  <span class="tile-name">{name}</span>
  {#if meta.info || meta.size}
    <span class="tile-meta">
      <span class="tile-info">{meta.info}</span>
      {#if meta.size}<span class="tile-size">{meta.size}</span>{/if}
    </span>
  {/if}
  {#if audioB && subsB && (!audioB.empty || !subsB.empty)}
    <span class="tile-langs">
      <span class="tile-lang" title={audioB.title}><Volume2 class="ico-sm" aria-hidden="true" /><span class="sr-only">Audio : </span><span class:tile-lang--off={!audioB.empty && audioB.chips[0].excluded}>{audioB.empty ? "—" : langSummaryLabel(audioB)}</span></span>
      <span class="tile-lang" title={subsB.title}><Captions class="ico-sm" aria-hidden="true" /><span class="sr-only">Sous-titres : </span><span class:tile-lang--off={!subsB.empty && subsB.chips[0].excluded}>{subsB.empty ? "—" : langSummaryLabel(subsB)}</span></span>
    </span>
  {/if}
</Button>

<style>
  :global(.btn.tile) {
    display: flex; flex-direction: column; align-items: stretch; justify-content: flex-start; gap: var(--sp-2);
    width: 100%; height: auto; min-height: 0; padding: var(--sp-2); border: 0; border-radius: var(--r-card);
    text-align: left; font-weight: 400;
  }
  .tile-img {
    position: relative; display: flex; align-items: center; justify-content: center;
    aspect-ratio: 16 / 9; width: 100%; overflow: hidden;
    border-radius: var(--r-ctl); background: var(--color-layer-2);
    color: var(--color-subtext);
  }
  .tile-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .tile-img :global(.tile-ph) { width: 20px; height: 20px; }
  /* Sélection / curseur clavier : liseré d'accent autour de l'image (pas de fond teinté). */
  :global(.btn.tile--sel) .tile-img,
  :global(.btn.tile--focus) .tile-img { outline: 2px solid var(--color-accent); outline-offset: 0; }
  :global(.btn.tile--run) .tile-img { outline: 1px solid var(--color-accent); }
  /* Copie conseillée (source déjà HEVC / AV1) : liseré d'alerte, comme la teinte de la ligne en liste ; la sélection l'emporte. */
  :global(.btn.tile--warn:not(.tile--sel, .tile--focus)) .tile-img { outline: 1px solid var(--color-warning); }

  /* Pastille d'état : fond opaque (lisible sur une image claire comme sombre), liseré de sa couleur, ombre très légère
     (--sh-badge, 10 %) pour la détacher de l'image. */
  .tile-badge {
    position: absolute; top: var(--sp-2); right: var(--sp-2);
    display: inline-flex; align-items: center; gap: var(--sp-1);
    box-sizing: border-box; padding: 0 var(--sp-3); height: 20px; border-radius: var(--r-ctl);
    background: var(--color-layer-3); border: 1px solid var(--color-border2); box-shadow: var(--sh-badge);
    font-size: var(--fs-2xs); font-weight: 600; line-height: 18px; color: var(--color-text);
    font-variant-numeric: tabular-nums;
  }
  .tile-badge--danger { border-color: var(--color-danger); }
  .tile-badge--warn { border-color: var(--color-warning); }
  .tile-badge--success { border-color: var(--color-success); }
  .tile-badge--danger :global(.ico-sm) { color: var(--color-danger); }
  .tile-badge--warn :global(.ico-sm) { color: var(--color-warning); }
  .tile-badge--success :global(.ico-sm) { color: var(--color-success); }
  /* Statut aussi sur l'image : liseré de la couleur de l'état (la sélection et le curseur l'emportent). */
  :global(.btn.tile--tone-danger:not(.tile--sel, .tile--focus)) .tile-img { outline: 2px solid var(--color-danger); }
  :global(.btn.tile--tone-warn:not(.tile--sel, .tile--focus)) .tile-img { outline: 2px solid var(--color-warning); }
  :global(.btn.tile--tone-success:not(.tile--sel, .tile--focus)) .tile-img { outline: 1px solid var(--color-success); }
  .tile-badge--danger { color: var(--color-danger); }
  .tile-badge--warn { color: var(--color-warning); }
  .tile-badge--success { color: var(--color-success); }
  /* Fichier en cours : pastille « 47 % » (liseré d'accent) et jauge posée en bas de l'image, sur un fond opaque avec la même
     ombre légère que la pastille : lisible sur une image claire comme sombre. */
  .tile-badge--run { border-color: var(--color-accent); }
  .tile-prog {
    position: absolute; left: var(--sp-2); right: var(--sp-2); bottom: var(--sp-2); height: 6px;
    border-radius: 3px; background: var(--color-layer-3); box-shadow: var(--sh-badge); overflow: hidden;
  }
  .tile-prog-fill { display: block; height: 100%; border-radius: 3px; background: var(--color-accent-fill); transition: width calc(0.3s * var(--motion-scale, 1)) ease-out; }
  :global(.btn.tile--paused) .tile-prog-fill { background: var(--color-warning); }

  .tile-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 var(--sp-1); }
  /* Méta : infos à gauche (tronquées si besoin), taille épinglée à droite, toujours visible. */
  .tile-meta { display: flex; align-items: baseline; gap: var(--sp-3); min-width: 0; padding: 0 var(--sp-1); }
  .tile-info { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tile-size { flex: none; white-space: nowrap; }
  .tile-name { font-size: var(--fs-sm); color: var(--color-text); }
  .tile-meta { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  /* Langues conservées : audio puis sous-titres, comme les pastilles de la liste (« fre +2 »). */
  .tile-langs { display: flex; align-items: center; gap: var(--sp-5); min-width: 0; padding: 0 var(--sp-1); font-size: var(--fs-xs); color: var(--color-subtext); }
  .tile-lang { display: inline-flex; align-items: center; gap: var(--sp-2); min-width: 0; white-space: nowrap; }
  .tile-lang--off { text-decoration: line-through; }
</style>
