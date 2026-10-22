<!-- AppearanceMotionGroup.svelte — Paramètres › Apparence › Animations.
     Un niveau global (Complet / Réduit / Aucun) qui plafonne tout, une vitesse globale
     (variable CSS --motion-scale) et le réglage Windows restent toujours visibles ; le détail par
     famille (pages et menu latéral · fenêtres et menus · retours visuels · listes · progression)
     est replié par défaut pour raccourcir la page. Le texte replié reste dans le DOM : la recherche
     le retrouve et `revealElement` (searchHighlight.ts) déplie le <details> avant de scroller.
     Même mécanique que les autres réglages d'apparence : appearance.setMotion() assainit, applique sur
     <html> et persiste (export/import de config « Thème & apparence » inclus). -->
<script lang="ts">
  import { RotateCcw, Play, Plus, Minus, Shuffle, ChevronRight } from "@lucide/svelte";
  import { listAnimate } from "$lib/actions/listAnimate";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";
  import { hitDurationMs, hitStyle } from "$lib/motion";
  import {
    type MotionLevel, type MotionSpeed, type TabAnim, type SurfaceAnim, type HitStyle, type HitDuration, type ListAnim, type ListDuration,
  } from "$lib/stores/appearance/motionModel";
  import { Button, SettingGroup, SettingRow, Segmented } from "$components/base";
  import MotionOption from "./MotionOption.svelte";

  const m = $derived(appearance.motion);
  const r = $derived(appearance.resolvedMotion);

  // ── Windows « Effets d'animation » désactivé → prefers-reduced-motion ────────
  let osReduced = $state(false);
  $effect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    osReduced = mq.matches;
    const h = () => { osReduced = mq.matches; };
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  });

  // ── Libellés ───────────────────────────────────────────────────────────────
  const LEVELS: { id: MotionLevel; label: string; desc: string }[] = [
    { id: "full",    label: "Complet", desc: "Toutes les animations, selon les réglages ci-dessous." },
    { id: "reduced", label: "Réduit",  desc: "Fondus et retours d'état seulement : plus de glissement, de zoom, de pulsation ni de défilement animé." },
    { id: "none",    label: "Aucun",   desc: "Tout est instantané. Allège aussi le processeur pendant un encodage." },
  ];
  const SPEEDS: { id: MotionSpeed; label: string; hint: string }[] = [
    { id: "fast",   label: "Rapide",  hint: "×0,6" },
    { id: "normal", label: "Normale", hint: "×1" },
    { id: "slow",   label: "Lente",   hint: "×1,6" },
  ];
  const OS_CHOICES = [
    { id: "system", label: "Suivre Windows" },
    { id: "always", label: "Toujours animer" },
  ] as const;
  const TABS: { id: TabAnim; label: string }[] = [
    { id: "none", label: "Aucune" }, { id: "fade", label: "Fondu" }, { id: "slide", label: "Glissement" },
  ];
  const SURFACES: { id: SurfaceAnim; label: string }[] = [
    { id: "none", label: "Aucune" }, { id: "fade", label: "Fondu" }, { id: "zoom", label: "Zoom" },
  ];
  const HIT_STYLES: { id: HitStyle; label: string }[] = [
    { id: "none", label: "Aucune" }, { id: "fade", label: "Fondu" }, { id: "flash", label: "Clignotement" }, { id: "solid", label: "Fixe" },
  ];
  const HIT_DURATIONS: { id: HitDuration; label: string; hint: string }[] = [
    { id: "short", label: "Courte", hint: "1,2 s" }, { id: "normal", label: "Normale", hint: "1,8 s" }, { id: "long", label: "Longue", hint: "3,2 s" },
  ];
  const LIST_STYLES: { id: ListAnim; label: string }[] = [
    { id: "none", label: "Aucune" }, { id: "fade", label: "Fondu" }, { id: "slide", label: "Glissement" },
  ];
  const LIST_DURATIONS: { id: ListDuration; label: string; hint: string }[] = [
    { id: "short", label: "Courte", hint: "120 ms" }, { id: "normal", label: "Normale", hint: "200 ms" }, { id: "long", label: "Longue", hint: "350 ms" },
  ];
  const onOff = (on: string, off: string) => [{ id: true, label: on }, { id: false, label: off }] as const;

  // ── Plafond du niveau : une ligne est « limitée » si la valeur appliquée diffère du choix ──
  const levelNote = $derived(
    m.level === "none" ? "Coupé par le niveau « Aucun »." : "Limité par le niveau « Réduit » (remplacé par un fondu ou désactivé).",
  );

  let hitEl = $state<HTMLElement | null>(null);
  let hitTimer: ReturnType<typeof setTimeout> | undefined;
  function previewHit() {
    const el = hitEl;
    if (!el) return;
    clearTimeout(hitTimer);
    el.classList.remove("settings-hit");
    if (hitStyle() === "none") return;
    void el.offsetWidth; // relance l'animation même si la classe était déjà posée
    el.classList.add("settings-hit");
    hitTimer = setTimeout(() => el.classList.remove("settings-hit"), hitDurationMs());
  }
  $effect(() => () => clearTimeout(hitTimer));

  // ── Aperçu des listes : mêmes animations que le tableau et les listes de réglages ──
  let listDemo = $state([1, 2, 3, 4]);
  let listN = 4;
  const listAdd = () => { listDemo = [...listDemo.slice(0, 1), ++listN, ...listDemo.slice(1)]; };
  const listRemove = () => { if (listDemo.length > 1) listDemo = listDemo.slice(1); };
  const listShuffle = () => { listDemo = [...listDemo].sort(() => Math.random() - 0.5); };

  let demoPct = $state(35);
  function previewProgress() {
    const next = demoPct >= 85 ? 10 : demoPct + 30;
    demoPct = next;
  }

  const levelDesc = $derived(LEVELS.find((l) => l.id === m.level)?.desc);

  function resetAll() {
    appearance.resetMotion();
  }

  /** Détail par famille : replié par défaut (voir l'en-tête). */
  let familiesOpen = $state(false);
</script>

<SettingGroup
  title="Animations"
  description="Transitions, survols, défilement et indicateurs. Réduisez-les si l'interface vous paraît lente ou si l'encodage sollicite trop le processeur."
>
  <SettingRow title="Niveau d'animation" description={levelDesc}>
    <Segmented
      label="Niveau d'animation"
      options={LEVELS}
      value={m.level}
      onchange={(v) => appearance.setMotion({ level: v })}
    />
  </SettingRow>

  <MotionOption label="Vitesse globale" options={SPEEDS} value={m.speed}
    onpick={(v) => appearance.setMotion({ speed: v })}
    limited={m.level === "none"} limitedNote="Sans effet au niveau « Aucun »."
    hint="Multiplie la durée de toutes les transitions (Rapide ×0,6 · Lente ×1,6)." />

  <MotionOption label="Réglage de Windows" options={OS_CHOICES} value={m.os}
    onpick={(v) => appearance.setMotion({ os: v })}
    hint={osReduced && m.os === "system" ? undefined : "« Suivre Windows » coupe les animations si Windows est réglé sur « Réduire les animations »."}>
    {#snippet extra()}
      {#if osReduced && m.os === "system"}
        <p class="warn" role="status">
          Windows désactive actuellement les animations (Paramètres › Accessibilité › Effets visuels › Effets d'animation) :
          toutes les animations ci-dessous sont donc coupées. Choisissez « Toujours animer » pour les activer malgré ce réglage.
        </p>
      {/if}
    {/snippet}
  </MotionOption>

  <!-- Détail par famille : replié par défaut (page plus courte). Les titres de famille ne reprennent
       volontairement pas ceux des groupes de la page (« Navigation »…) : la recherche retrouve les lignes par leur texte. -->
  <details class="mo-more" bind:open={familiesOpen}>
    <summary class="mo-summary">
      <ChevronRight size={14} class="mo-chevron" aria-hidden="true" />
      <span class="mo-summary-title">Réglages par famille</span>
      <span class="mo-summary-hint">Pages et menu latéral · fenêtres et menus · retours visuels · listes · progression</span>
    </summary>

    <div class="mo-body">
      <h4 class="mo-sub">Pages et menu latéral</h4>
      <MotionOption label="Changement d'onglet" options={TABS} value={m.tab}
        onpick={(v) => appearance.setMotion({ tab: v })}
        limited={m.tab !== r.tab} limitedNote={levelNote}
        hint="Affichage d'une page (Accueil, Encodage, Nommage, Statistiques, Logs, Paramètres)." />

      <MotionOption label="Animation de la barre latérale" options={onOff("Animée", "Instantanée")} value={m.sidebar}
        onpick={(v) => appearance.setMotion({ sidebar: v })}
        limited={m.sidebar !== r.sidebar} limitedNote={levelNote}
        hint="Transition de largeur quand on réduit ou déplie le menu latéral, ou bascule immédiate." />

      <MotionOption label="Défilement fluide" options={onOff("Activé", "Désactivé")} value={m.smoothScroll}
        onpick={(v) => appearance.setMotion({ smoothScroll: v })}
        limited={m.smoothScroll !== r.smoothScroll} limitedNote={levelNote}
        hint="Liste de fichiers (ligne sélectionnée), recherche dans les paramètres, éditeur de thème." />

      <h4 class="mo-sub">Fenêtres et menus</h4>
      <MotionOption label="Ouverture des fenêtres" options={SURFACES} value={m.modal}
        onpick={(v) => appearance.setMotion({ modal: v })}
        limited={m.modal !== r.modal} limitedNote={levelNote}
        hint="Informations, commande FFmpeg, erreurs, renommage, choix de pistes, raccourcis." />

      <MotionOption label="Ouverture des menus contextuels" options={SURFACES} value={m.menu}
        onpick={(v) => appearance.setMotion({ menu: v })}
        limited={m.menu !== r.menu} limitedNote={levelNote}
        hint="Clic droit sur un fichier, sous-menus compris." />

      <h4 class="mo-sub">Retours visuels</h4>
      <MotionOption label="Effets de survol" options={onOff("Animés", "Instantanés")} value={m.hover}
        onpick={(v) => appearance.setMotion({ hover: v })}
        limited={m.hover !== r.hover} limitedNote={levelNote}
        hint="Transition de couleur des boutons, lignes et liens, ou changement immédiat." />

      <MotionOption label="Mise en évidence après une recherche" options={HIT_STYLES} value={m.hit}
        onpick={(v) => { appearance.setMotion({ hit: v }); previewHit(); }}
        limited={m.hit !== r.hit} limitedNote={levelNote}
        hint="Contour affiché autour du réglage trouvé quand on ouvre un résultat de la recherche des paramètres." />

      <SettingRow title="Durée de la mise en évidence">
        <Segmented
          label="Durée de la mise en évidence"
          options={HIT_DURATIONS}
          value={m.hitDuration}
          onchange={(v) => { appearance.setMotion({ hitDuration: v }); previewHit(); }}
        />
        {#snippet below()}
          <div class="demo-row">
            <span class="hit-sample" bind:this={hitEl}>Chemin vers ffmpeg.exe</span>
            <Button size="sm" class="gap-1.5" onclick={previewHit}><Play size={12} /> Tester</Button>
          </div>
        {/snippet}
      </SettingRow>

      <h4 class="mo-sub">Listes</h4>
      <MotionOption label="Tableau de fichiers" options={LIST_STYLES} value={m.table}
        onpick={(v) => appearance.setMotion({ table: v })}
        limited={m.table !== r.table} limitedNote={levelNote}
        hint="Retrait d'une ligne, tri, filtre et réordonnancement. Fondu : la ligne s'efface sur place. Glissement : les autres lignes se déplacent aussi (à éviter avec de très longues listes)." />

      <MotionOption label="Listes des paramètres" options={LIST_STYLES} value={m.list}
        onpick={(v) => appearance.setMotion({ list: v })}
        limited={m.list !== r.list} limitedNote={levelNote}
        hint="Ajout et retrait d'éléments (exclusions, sources personnalisées…). Glissement : léger zoom et déplacement des voisins." />

      <MotionOption label="Durée des animations de listes" options={LIST_DURATIONS} value={m.listDuration}
        onpick={(v) => appearance.setMotion({ listDuration: v })}
        hint="Multipliée par la vitesse globale.">
        {#snippet extra()}
          <div class="list-demo">
            <div class="list-demo-col">
              <span class="sub-label">Liste</span>
              <ul class="demo-list" use:listAnimate>
                {#each listDemo as n (n)}<li class="demo-item">Élément {n}</li>{/each}
              </ul>
            </div>
            <div class="list-demo-col">
              <span class="sub-label">Tableau</span>
              <table class="demo-table"><tbody use:listAnimate={{ table: true, add: false }}>
                {#each listDemo as n (n)}<tr><td>Ligne {n}</td></tr>{/each}
              </tbody></table>
            </div>
          </div>
          <div class="demo-row">
            <Button size="sm" class="gap-1.5" onclick={listAdd}><Plus size={12} /> Ajouter</Button>
            <Button size="sm" class="gap-1.5" onclick={listRemove}><Minus size={12} /> Retirer</Button>
            <Button size="sm" class="gap-1.5" onclick={listShuffle}><Shuffle size={12} /> Mélanger</Button>
          </div>
        {/snippet}
      </MotionOption>

      <h4 class="mo-sub">Progression et activité</h4>
      <MotionOption label="Barres de progression" options={onOff("Fluides", "Instantanées")} value={m.progress}
        onpick={(v) => appearance.setMotion({ progress: v })}
        limited={m.progress !== r.progress} limitedNote={levelNote}
        hint="Largeur animée à chaque mise à jour, ou saut direct. « Instantanées » épargne le processeur si l'encodage envoie des mises à jour très fréquentes.">
        {#snippet extra()}
          <div class="demo-row">
            <span class="demo-bar" aria-hidden="true"><span class="bar-fill demo-bar-fill" style="width: {demoPct}%"></span></span>
            <Button size="sm" class="gap-1.5" onclick={previewProgress}><Play size={12} /> Tester</Button>
          </div>
        {/snippet}
      </MotionOption>

      <MotionOption label="Indicateurs pulsants" options={onOff("Activés", "Désactivés")} value={m.pulse}
        onpick={(v) => appearance.setMotion({ pulse: v })}
        limited={m.pulse !== r.pulse} limitedNote={levelNote}
        hint="Point d'état de la barre du haut et du bandeau de progression pendant un encodage.">
        {#snippet extra()}
          <div class="demo-row"><span class="dot dot-pulse" aria-hidden="true"></span></div>
        {/snippet}
      </MotionOption>
    </div>
  </details>

  <SettingRow title="Réinitialiser les animations" description="Rétablit le niveau, la vitesse et chaque réglage par famille.">
    <Button size="sm" class="gap-1.5" onclick={resetAll}><RotateCcw size={12} /> Réinitialiser</Button>
  </SettingRow>
</SettingGroup>

<style>
  /* Détail par famille (<details>). Les lignes viennent de MotionOption → SettingRow (autres composants) : :global. */
  .mo-more { border-top: 1px solid var(--color-border); }
  .mo-summary {
    display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-4) var(--sp-6); min-height: 48px;
    cursor: pointer; list-style: none; user-select: none;
  }
  .mo-summary::-webkit-details-marker { display: none; }
  .mo-summary:hover { background: color-mix(in srgb, var(--color-text) 4%, transparent); }
  .mo-summary:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
  .mo-summary-title { font-size: var(--fs-md); color: var(--color-text); }
  .mo-summary-hint { flex: 1 1 0; min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mo-summary :global(.mo-chevron) { flex-shrink: 0; color: var(--color-subtext); transition: transform calc(0.15s * var(--motion-scale, 1)); }
  .mo-more[open] .mo-summary :global(.mo-chevron) { transform: rotate(90deg); }
  .mo-sub { margin: 0; padding: var(--sp-3) var(--sp-6); font-size: var(--fs-xs); font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--color-subtext); background: color-mix(in srgb, var(--color-text) 3%, transparent); border-top: 1px solid var(--color-border); }
  .mo-more + :global(.setting-row) { border-top: 1px solid var(--color-border); }
  .mo-body :global(.setting-row) { border-top: 1px solid var(--color-border); }
  .mo-body .mo-sub + :global(.setting-row) { border-top: 0; }

  .sub-label { display: block; margin: 0 0 6px; font-size: var(--fs-xs); color: var(--color-subtext); }

  .warn { margin: 0; padding: 8px 12px; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-text); background: color-mix(in srgb, var(--color-warning) 9%, var(--color-panel)); border: 1px solid color-mix(in srgb, var(--color-warning) 35%, var(--color-border)); border-radius: var(--r-ctl); }

  /* Aperçus. */
  .list-demo { display: flex; gap: 16px; }
  .list-demo-col { flex: 1 1 0; min-width: 0; max-width: 220px; }
  .demo-list { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
  .demo-item, .demo-table td { padding: 4px 10px; font-size: var(--fs-xs); color: var(--color-text); background: var(--color-field); border: 1px solid var(--color-border); border-radius: var(--r-ctl); }
  /* Neutralise les règles globales `tbody tr` du tableau de fichiers (hauteur fixe, animation d'entrée). */
  .demo-table tr { height: auto; max-height: none; animation: none; }
  .demo-table td { overflow: visible; white-space: normal; }
  .demo-table { width: 100%; margin-top: 4px; border-collapse: separate; border-spacing: 0 3px; }
  .demo-row { display: flex; align-items: center; gap: 12px; margin-top: 4px; }
  .list-demo + .demo-row { margin-top: 12px; }
  .hit-sample { padding: 4px 10px; font-size: var(--fs-xs); color: var(--color-text); background: var(--color-field); border: 1px solid var(--color-border); border-radius: var(--r-ctl); }
  .demo-bar { flex: 1 1 0; max-width: 260px; height: 6px; overflow: hidden; background: var(--color-field); border: 1px solid var(--color-border); border-radius: 999px; }
  .demo-bar-fill { display: block; height: 100%; background: var(--color-accent); border-radius: 999px; transition: width calc(0.3s * var(--motion-scale, 1)) ease; }
  .dot { width: 6px; height: 6px; flex-shrink: 0; border-radius: 50%; background: var(--color-accent); }
  .dot-pulse { animation: pulse 1.8s ease-in-out infinite; }
  @keyframes pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.4; transform: scale(0.8); } }
</style>
