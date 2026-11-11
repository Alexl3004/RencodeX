<!--
  InspectorHeader — en-tête FIXE de l'inspecteur (hors zone de défilement), sur le même plan que le contenu (layer-0).
  UNE structure de hauteur constante pour les trois états, pour que l'inspecteur ne change pas de taille à la sélection :
    nom · dossier (+ actions à droite) / faits sur une ligne / « Sortie » sous un filet.
  Mono : nom du fichier, dossier, « Film · 4,2 Go · 1 h 52 · MKV » (libellés dans l'infobulle), nom de sortie.
  Multi : « N fichiers sélectionnés », « Sélection multiple », sous-ligne du modèle (« taille · durée »), sortie propre à chaque fichier.
  Fantôme : noms des champs en atténué (« Nom du fichier », « Dossier », « Type · Taille · Durée · Conteneur », « Sortie — »).
  Chaque ligne est tronquée avec « … » (texte complet dans l'infobulle). Contenu décidé par #lib/inspector/headerModel.
  Hiérarchie par la typographie seule : ni tuile d'icône, ni cases bordées, ni pastille de statut (la ligne du tableau la montre).
  Actions (mono seulement, `path` fourni) : « Copier le chemin » (presse-papiers) et « Ouvrir le dossier » (explorateur,
  repli sur le plus proche dossier existant côté Rust).
-->
<script lang="ts">
  import { Check, Copy, FolderOpen } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Button } from "#components/base";
  import { appLog } from "#lib/stores/app/appLog";
  import type { InspectorHeaderModel } from "#lib/inspector/headerModel";

  type Props = {
    model: InspectorHeaderModel;
    ghost?: boolean;
    /** Chemin du fichier unique ciblé ; absent en multi / fantôme (pas d'actions). */
    path?: string | null;
    /** Carte du fichier unique : faits clés + nom de sortie ; absent → en-tête compact. */
    card?: { facts: { label: string; value: string }[]; outputName: string | null } | null;
  };
  let { model, ghost = false, path = null, card = null }: Props = $props();

  // Dossier parent (affichage seulement) : tout ce qui précède le dernier séparateur.
  const dir = $derived(path ? path.replace(/[\\/][^\\/]*$/, "") : null);

  // Faits clés sur une ligne : valeurs connues seulement ; l'infobulle redonne les libellés.
  const single = $derived(model.kind === "single");
  // Ligne des faits : mono → faits clés connus ; multi → sous-ligne du modèle (« taille · durée ») ; fantôme → rien.
  const facts = $derived(
    single && card ? card.facts.filter((f) => f.value !== "—").map((f) => f.value).join(" · ")
      : model.kind === "multi" ? model.subtitle : "",
  );
  const factsTitle = $derived(single && card ? card.facts.map((f) => `${f.label} : ${f.value}`).join("\n") : facts);

  // Libellés de remplacement (en atténué) quand une ligne n'a pas de valeur dans cet état : l'en-tête montre toujours
  // les champs qu'il affichera, jamais un bandeau vide.
  const FACT_LABELS = "Type · Taille · Durée · Conteneur";
  const nameText = $derived(ghost ? "Nom du fichier" : model.title);
  const dirText = $derived(dir ?? (model.kind === "multi" ? "Sélection multiple" : "Dossier"));
  const factsText = $derived(facts || FACT_LABELS);
  const outReal = $derived(single && !!card?.outputName);
  const outText = $derived(outReal ? (card?.outputName ?? "—") : model.kind === "multi" ? "Propre à chaque fichier" : "—");

  // Confirmation en place : l'icône devient ✓ pendant 1,2 s (même durée que les autres boutons « Copier » de l'app).
  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(copyTimer));

  async function copyPath() {
    if (!path) return;
    try {
      await navigator.clipboard.writeText(path);
      appLog(`Chemin copié : ${path}`, "info");
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1200);
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
    }
  }

  function openFolder() {
    if (!path) return;
    invoke("reveal_in_explorer", { path }).catch((e) => console.error("reveal_in_explorer", e));
  }
</script>

<!-- Une seule structure pour les trois états (fantôme, mono, multi) : 4 lignes de hauteur fixe ; une ligne sans valeur
     affiche le nom du champ en atténué (« Nom du fichier », « Type · Taille · Durée · Conteneur »…). L'en-tête garde donc exactement la même hauteur quand on passe
     de l'état vide à un fichier sélectionné, puis à plusieurs : les onglets et le panneau ne bougent jamais. -->
<header class="ih" data-kind={model.kind}>
  <div class="ic-row">
    <div class="ih-text">
      <div class="ic-name" class:ic-ph={ghost} title={ghost ? undefined : model.title}>{nameText}</div>
      <div class="ic-dir" class:ic-ph={!dir} title={dir ?? undefined}>{dirText}</div>
    </div>
    {#if model.kind === "single" && path}
      <div class="ih-side">
        <Button variant="ghost" size="sm" class="ih-btn" title={copied ? "Chemin copié" : "Copier le chemin"} aria-label={copied ? "Chemin copié" : "Copier le chemin du fichier"} onclick={copyPath}>
          {#if copied}<Check class="ico" aria-hidden="true" />{:else}<Copy class="ico" aria-hidden="true" />{/if}
        </Button>
        <Button variant="ghost" size="sm" class="ih-btn" title="Ouvrir le dossier" aria-label="Ouvrir le dossier du fichier" onclick={openFolder}>
          <FolderOpen class="ico" aria-hidden="true" />
        </Button>
      </div>
    {/if}
  </div>
  <p class="ic-facts" class:ic-ph={!facts} title={facts ? factsTitle : undefined}>{factsText}</p>
  <p class="ic-out" title={outReal ? outText : undefined}>
    <span>Sortie</span><b class:ic-ph={!outReal}>{outText}</b>
  </p>
</header>

<style>
  /* Sur le plan du contenu (layer-0) : seule la bande d'onglets dessous est teintée. Trois niveaux de texte, rien
     d'encadré : nom (600) → faits (une ligne) → sortie (sous un filet). Chaque ligne tient sur UNE ligne (« … »,
     texte complet dans l'infobulle) : c'est ce qui rend la hauteur constante. */
  .ih {
    box-sizing: border-box;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    min-width: 0;
    padding: var(--sp-5) var(--sp-4) var(--sp-4) var(--sp-5);
    background: var(--color-layer-0);
    border-bottom: 1px solid var(--color-border);
  }
  .ic-row { display: flex; align-items: flex-start; gap: var(--sp-4); min-width: 0; }
  .ih-text { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }
  .ic-name,
  .ic-dir,
  .ic-facts { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ic-name { font-size: var(--fs-body-lg); font-weight: 600; line-height: 1.3; color: var(--color-text); }
  .ic-dir { margin-top: var(--sp-1); font-size: var(--fs-caption); line-height: 1.3; color: var(--color-subtext); direction: rtl; text-align: left; }
  .ic-facts { margin: 0; font-size: var(--fs-body); line-height: 1.3; color: var(--color-text); font-variant-numeric: tabular-nums; user-select: text; }
  .ic-out { display: flex; align-items: baseline; gap: var(--sp-4); min-width: 0; margin: var(--sp-1) 0 0; padding-top: var(--sp-3); border-top: 1px solid var(--row-line); font-size: var(--fs-caption); line-height: 1.3; color: var(--color-subtext); }
  .ic-out b { flex: 1 1 0; min-width: 0; font-size: var(--fs-sm); font-weight: 400; color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: text; }
  /* Libellé de remplacement (pas de valeur dans cet état) : atténué et non gras, mais lisible (pas d'opacité). */
  .ic-ph,
  .ic-out b.ic-ph { font-weight: 400; color: var(--color-subtext); user-select: none; }
  .ih-side { flex: 0 0 auto; display: flex; align-items: center; gap: var(--sp-2); }
  /* Boutons-icônes : carrés, sans remplissage latéral. */
  .ih-side :global(.ih-btn) { padding: var(--sp-2); min-width: 0; }
</style>
