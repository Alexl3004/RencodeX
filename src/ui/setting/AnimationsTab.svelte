<!-- AnimationsTab.svelte — Paramètres › Animations.
     Un niveau global (Complet / Réduit / Aucun) qui plafonne tout, une vitesse globale
     (variable CSS --motion-scale) et un réglage par famille d'animation, rangés en
     groupes : Général · Navigation · Fenêtres et menus · Retours visuels ·
     Progression et activité · Notifications.
     Même mécanique que AppearanceSection : appearance.setMotion() assainit, applique sur
     <html> et persiste (export/import de config « Thème & apparence » inclus). -->
<script lang="ts">
  import { RotateCcw, Play, BellRing, Plus, Minus, Shuffle } from "@lucide/svelte";
  import { listAnimate } from "$lib/actions/listAnimate";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";
  import { toasts } from "$lib/stores/app/toasts.svelte";
  import { hitDurationMs, hitStyle } from "$lib/motion";
  import {
    DEFAULT_TOAST_PREFS, TOAST_ENTER_ANIMS, TOAST_EXIT_ANIMS,
    type ToastEnterAnim, type ToastExitAnim,
  } from "$lib/stores/appearance/toastPrefsModel";
  import {
    type MotionLevel, type MotionSpeed, type TabAnim, type SurfaceAnim, type HitStyle, type HitDuration, type ListAnim, type ListDuration,
  } from "$lib/stores/appearance/motionModel";
  import { Button, SettingGroup, SettingRow, Segmented } from "$components/base";
  import MotionOption from "./MotionOption.svelte";

  const m = $derived(appearance.motion);
  const r = $derived(appearance.resolvedMotion);
  const prefs = $derived(appearance.toast);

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
  const ENTER_LABEL: Record<ToastEnterAnim, string> = {
    none: "Aucune", fade: "Fondu", slide: "Glissement", rise: "Montée", scale: "Zoom", pop: "Rebond", blur: "Flou",
  };
  const EXIT_LABEL: Record<ToastExitAnim, string> = {
    none: "Aucune", fade: "Fondu", slide: "Glissement", scale: "Réduction", blur: "Flou", swipe: "Balayage",
  };
  const ENTERS = TOAST_ENTER_ANIMS.map((id) => ({ id, label: ENTER_LABEL[id] }));
  const EXITS  = TOAST_EXIT_ANIMS.map((id) => ({ id, label: EXIT_LABEL[id] }));

  const onOff = (on: string, off: string) => [{ id: true, label: on }, { id: false, label: off }] as const;

  // ── Plafond du niveau : une ligne est « limitée » si la valeur appliquée diffère du choix ──
  const levelNote = $derived(
    m.level === "none" ? "Coupé par le niveau « Aucun »." : "Limité par le niveau « Réduit » (remplacé par un fondu ou désactivé).",
  );
  const toastLimited = (kind: string) => m.level === "none" || (m.level === "reduced" && kind !== "none" && kind !== "fade");

  // ── Aperçus ────────────────────────────────────────────────────────────────
  // Les doublons (même type + message) sont fusionnés par le store : un compteur garantit
  // un NOUVEAU toast à chaque clic, donc une animation d'entrée rejouée.
  let n = 0;
  function previewToast() {
    toasts.info(`Aperçu de l'animation (n° ${++n})`, { title: "Notification", duration: 3500 });
  }
  function testAllToasts() {
    const k = ++n;
    toasts.success(`Opération réussie (n° ${k})`);
    toasts.info(`Information (n° ${k})`, { title: "Titre" });
    toasts.warn(`Attention, espace disque faible (n° ${k})`);
    toasts.error(`Échec de l'encodage (n° ${k})`, { duration: 8000, action: { label: "Réessayer", emphasis: "primary", onClick: () => {} } });
  }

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
    appearance.setToast({ enter: DEFAULT_TOAST_PREFS.enter, exit: DEFAULT_TOAST_PREFS.exit });
  }
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Animations</h2>
      <p class="section-desc">Transitions, effets de survol, défilement et indicateurs. Réduisez-les si l'interface vous paraît lente ou si l'encodage sollicite trop le processeur.</p>
    </div>
  </header>

  <!-- ── Général ──────────────────────────────────────────────────────────── -->
  <SettingGroup title="Général">
    <SettingRow title="Niveau d'animation" description={levelDesc}>
      <Segmented
        label="Niveau d'animation"
        options={LEVELS}
        value={m.level}
        onchange={(v) => appearance.setMotion({ level: v })}
      />
    </SettingRow>

    <MotionOption label="Vitesse globale" options={SPEEDS} value={m.speed}
      onpick={(v) => { appearance.setMotion({ speed: v }); previewToast(); }}
      limited={m.level === "none"} limitedNote="Sans effet au niveau « Aucun »."
      hint="Multiplie la durée de toutes les transitions, notifications comprises (Rapide ×0,6 · Lente ×1,6)." />

    <MotionOption label="Réglage de Windows" options={OS_CHOICES} value={m.os}
      onpick={(v) => { appearance.setMotion({ os: v }); if (v === "always") previewToast(); }}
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
  </SettingGroup>

  <!-- ── Navigation ───────────────────────────────────────────────────────── -->
  <SettingGroup title="Navigation">
    <MotionOption label="Changement d'onglet" options={TABS} value={m.tab}
      onpick={(v) => appearance.setMotion({ tab: v })}
      limited={m.tab !== r.tab} limitedNote={levelNote}
      hint="Affichage d'une page (Accueil, Encodage, Nommage, Statistiques, Logs, Paramètres)." />

    <MotionOption label="Barre latérale" options={onOff("Animée", "Instantanée")} value={m.sidebar}
      onpick={(v) => appearance.setMotion({ sidebar: v })}
      limited={m.sidebar !== r.sidebar} limitedNote={levelNote}
      hint="Transition de largeur quand on réduit ou déplie le menu latéral, ou bascule immédiate." />

    <MotionOption label="Défilement fluide" options={onOff("Activé", "Désactivé")} value={m.smoothScroll}
      onpick={(v) => appearance.setMotion({ smoothScroll: v })}
      limited={m.smoothScroll !== r.smoothScroll} limitedNote={levelNote}
      hint="Liste de fichiers (ligne sélectionnée), recherche dans les paramètres, éditeur de thème." />
  </SettingGroup>

  <!-- ── Fenêtres et menus ────────────────────────────────────────────────── -->
  <SettingGroup title="Fenêtres et menus">
    <MotionOption label="Ouverture des fenêtres" options={SURFACES} value={m.modal}
      onpick={(v) => appearance.setMotion({ modal: v })}
      limited={m.modal !== r.modal} limitedNote={levelNote}
      hint="Informations, commande FFmpeg, erreurs, renommage, choix de pistes, raccourcis." />

    <MotionOption label="Ouverture des menus contextuels" options={SURFACES} value={m.menu}
      onpick={(v) => appearance.setMotion({ menu: v })}
      limited={m.menu !== r.menu} limitedNote={levelNote}
      hint="Clic droit sur un fichier, sous-menus compris." />
  </SettingGroup>

  <!-- ── Retours visuels ──────────────────────────────────────────────────── -->
  <SettingGroup title="Retours visuels">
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
  </SettingGroup>

  <!-- ── Listes ───────────────────────────────────────────────────────────── -->
  <SettingGroup title="Listes">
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
  </SettingGroup>

  <!-- ── Progression et activité ──────────────────────────────────────────── -->
  <SettingGroup title="Progression et activité">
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
  </SettingGroup>

  <!-- ── Notifications ────────────────────────────────────────────────────── -->
  <SettingGroup
    title="Notifications"
    description="Animations des bulles de notification. Position, durée, largeur et comportement restent dans Paramètres › Notifications."
  >
    <MotionOption label="Animation d'entrée" options={ENTERS} value={prefs.enter}
      onpick={(v) => { appearance.setToast({ enter: v }); previewToast(); }}
      limited={toastLimited(prefs.enter)} limitedNote={levelNote} />

    <MotionOption label="Animation de sortie" options={EXITS} value={prefs.exit}
      onpick={(v) => { appearance.setToast({ exit: v }); previewToast(); }}
      limited={toastLimited(prefs.exit)} limitedNote={levelNote} />

    <SettingRow title="Aperçu des notifications">
      <Button size="sm" class="gap-1.5" onclick={previewToast}><Play size={12} /> Aperçu</Button>
      <Button size="sm" class="gap-1.5" onclick={testAllToasts}><BellRing size={12} /> Tester les 4 types</Button>
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Réinitialisation">
    <SettingRow title="Réinitialiser les animations" description="Rétablit le niveau, la vitesse et chaque réglage par famille.">
      <Button size="sm" class="gap-1.5" onclick={resetAll}><RotateCcw size={12} /> Réinitialiser</Button>
    </SettingRow>
  </SettingGroup>
</section>

<style>
  .content-section { padding: 28px 32px; display: flex; flex-direction: column; gap: 24px; }
  .section-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 4px; padding-bottom: 20px; border-bottom: 1px solid var(--color-border); }
  .section-title { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); letter-spacing: -0.02em; margin: 0 0 6px; }
  .section-desc { font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.6; max-width: 420px; margin: 0; }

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
