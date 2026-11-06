<!--
  InspectorHeader — en-tête FIXE de l'inspecteur (hors zone de défilement) : titre + sous-ligne, et à droite, pour un
  fichier unique, sa pastille de statut et deux actions rapides.
  Mono : nom du fichier · « type · taille · durée · préréglage ». Multi : « N fichiers sélectionnés » · « taille · durée ».
  `ghost` (aucune cible) : invite discrète, sans sous-ligne ni actions. Hauteur = `--bar-h` dans tous les états (pas de saut de
  mise en page) : le filet du bas reste aligné avec celui de la barre de filtres du tableau.
  Les deux lignes sont tronquées avec « … » ; le texte complet est dans l'infobulle. Contenu décidé par #lib/inspector/headerModel.
  Mono = CARTE (proposition B) : icône de type, nom sur 2 lignes, dossier, pastille de statut, actions, puis 4 faits clés
  (Type · Taille · Durée · Conteneur) et le nom de sortie. La hauteur est alors libre ; fantôme et multi gardent `--bar-h`.
  Actions (mono seulement, `path` fourni) : « Copier le chemin » (presse-papiers) et « Ouvrir le dossier » (explorateur,
  repli sur le plus proche dossier existant côté Rust). Statut : même pastille (StatusPill) que la ligne du tableau.
-->
<script lang="ts">
  import { ArrowRight, Copy, FileVideo, FolderOpen } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Button } from "#components/base";
  import StatusPill from "#components/fileTable/StatusPill.svelte";
  import { appLog } from "#lib/stores/app/appLog";
  import type { Tone } from "#lib/fileTable/statusView";
  import type { InspectorHeaderModel } from "#lib/inspector/headerModel";

  type Props = {
    model: InspectorHeaderModel;
    ghost?: boolean;
    /** Statut du fichier unique ciblé (libellé + teinte) ; absent en multi / fantôme. */
    status?: { label: string; tone: Tone; soft?: boolean } | null;
    /** Chemin du fichier unique ciblé ; absent en multi / fantôme (pas d'actions). */
    path?: string | null;
    /** Carte du fichier unique : faits clés + nom de sortie ; absent → en-tête compact. */
    card?: { facts: { label: string; value: string }[]; outputName: string | null } | null;
  };
  let { model, ghost = false, status = null, path = null, card = null }: Props = $props();

  // Dossier parent (affichage seulement) : tout ce qui précède le dernier séparateur.
  const dir = $derived(path ? path.replace(/[\\/][^\\/]*$/, "") : null);

  async function copyPath() {
    if (!path) return;
    try {
      await navigator.clipboard.writeText(path);
      appLog(`Chemin copié : ${path}`, "info");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
    }
  }

  function openFolder() {
    if (!path) return;
    invoke("reveal_in_explorer", { path }).catch((e) => console.error("reveal_in_explorer", e));
  }
</script>

<header class="ih" class:ih-ghost={ghost} class:ih-card={!!card && (ghost || model.kind === "single")} data-kind={model.kind}>
  {#if card && (ghost || model.kind === "single")}
    <div class="ic-row">
      <div class="ic-ico" class:ic-ghost={ghost} aria-hidden="true"><FileVideo class="ic-svg" /></div>
      <div class="ih-text">
        <div class="ic-name" class:ic-ghost={ghost} title={ghost ? undefined : model.title}>{model.title}</div>
        {#if dir}<div class="ic-dir" title={dir}>{dir}</div>{/if}
      </div>
      <div class="ih-side">
        {#if !ghost && status}
          <StatusPill tone={status.tone} soft={status.soft ?? false}>{status.label}</StatusPill>
        {/if}
        {#if !ghost && path}
          <Button variant="ghost" size="sm" class="ih-btn" title="Copier le chemin" aria-label="Copier le chemin du fichier" onclick={copyPath}>
            <Copy class="ico-sm" aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="sm" class="ih-btn" title="Ouvrir le dossier" aria-label="Ouvrir le dossier du fichier" onclick={openFolder}>
            <FolderOpen class="ico-sm" aria-hidden="true" />
          </Button>
        {/if}
      </div>
    </div>
    <dl class="ic-facts" class:ic-ghost={ghost}>
      {#each card.facts as f (f.label)}
        <div title={f.value}><dt>{f.label}</dt><dd>{f.value}</dd></div>
      {/each}
    </dl>
    {#if card.outputName}
      <div class="ic-out" class:ic-ghost={ghost} title={ghost ? undefined : card.outputName}>
        <ArrowRight class="ico-sm" aria-hidden="true" />
        <span>Sortie</span><b>{card.outputName}</b>
      </div>
    {/if}
  {:else}
  <div class="ih-text">
    <div class="ih-title" title={ghost ? undefined : model.title}>{model.title}</div>
    <!-- Sous-ligne toujours rendue (espace insécable à défaut) : la hauteur de l'en-tête ne varie pas. -->
    <div class="ih-sub" title={model.subtitle || undefined}>{model.subtitle || "\u00A0"}</div>
  </div>
  {#if !ghost && model.kind === "single"}
    <div class="ih-side">
      {#if status}
        <StatusPill tone={status.tone} soft={status.soft ?? false}>{status.label}</StatusPill>
      {/if}
      {#if path}
        <Button variant="ghost" size="sm" class="ih-btn" title="Copier le chemin" aria-label="Copier le chemin du fichier" onclick={copyPath}>
          <Copy class="ico-sm" aria-hidden="true" />
        </Button>
        <Button variant="ghost" size="sm" class="ih-btn" title="Ouvrir le dossier" aria-label="Ouvrir le dossier du fichier" onclick={openFolder}>
          <FolderOpen class="ico-sm" aria-hidden="true" />
        </Button>
      {/if}
    </div>
  {/if}
  {/if}
</header>

<style>
  .ih {
    box-sizing: border-box;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    height: var(--bar-h);
    padding: 0 var(--sp-4) 0 var(--sp-5);
    min-width: 0;
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-border);
  }
  /* Carte (mono) : colonne, hauteur libre. */
  .ih-card { flex-direction: column; align-items: stretch; gap: var(--sp-4); height: auto; padding: var(--sp-5) var(--sp-5) var(--sp-4); }
  .ic-row { display: flex; align-items: flex-start; gap: var(--sp-4); min-width: 0; }
  .ic-ico { flex: 0 0 auto; width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; border-radius: var(--radius-card); background: var(--color-layer-2); border: 1px solid var(--color-border2); color: var(--color-accent); }
  .ic-name { font-size: var(--fs-md); font-weight: 600; line-height: 1.3; color: var(--color-text); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; word-break: break-all; }
  /* Fantôme (aucune cible) : même structure que la carte réelle, valeurs « — », ton atténué mais lisible (pas d'opacité). */
  .ic-name.ic-ghost { font-weight: 400; color: var(--color-subtext); }
  .ic-ico :global(.ic-svg) { width: 18px; height: 18px; flex-shrink: 0; }
  .ic-ico.ic-ghost { color: var(--color-subtext2); }
  .ic-facts.ic-ghost dd, .ic-out.ic-ghost b { font-weight: 400; color: var(--color-subtext2); }
  .ic-dir { margin-top: 2px; font-size: var(--fs-2xs); color: var(--color-subtext2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
  .ic-facts { margin: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1px; background: var(--color-border); border: 1px solid var(--color-border); border-radius: var(--radius-card); overflow: hidden; }
  .ic-facts > div { background: var(--color-layer-1); padding: var(--sp-3) var(--sp-4); min-width: 0; }
  .ic-facts dt { font-size: var(--fs-2xs); color: var(--color-subtext); }
  .ic-facts dd { margin: 1px 0 0; font-size: var(--fs-xs); font-weight: 500; color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ic-out { display: flex; align-items: center; gap: var(--sp-4); min-width: 0; padding: var(--sp-3) var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); background: var(--color-layer-1); border: 1px dashed var(--color-border2); border-radius: var(--radius-card); }
  .ic-out b { flex: 1 1 0; min-width: 0; font-weight: 500; color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  @container inspector (max-width: 479px) { .ic-facts { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .ih-text {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 1px;
  }
  .ih-title,
  .ih-sub {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    line-height: 1.3;
  }
  .ih-title { font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); }
  .ih-sub { font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Fantôme : invite discrète, mais lisible (--color-subtext, pas d'opacité qui ferait tomber le contraste). */
  .ih-ghost .ih-title { font-weight: 400; color: var(--color-subtext); }
  .ih-side { flex: 0 0 auto; display: flex; align-items: center; gap: var(--sp-2); }
  /* Boutons-icônes : carrés, sans remplissage latéral, pour tenir dans la hauteur de la barre. */
  .ih-side :global(.ih-btn) { padding: var(--sp-2); min-width: 0; }
</style>
