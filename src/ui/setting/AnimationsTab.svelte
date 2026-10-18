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
  <div class="group">
    <h3 class="group-title">Général</h3>
    <div class="group-body">
      <div>
        <span class="field-label">Niveau d'animation</span>
        <div class="levels" role="radiogroup" aria-label="Niveau d'animation">
          {#each LEVELS as l (l.id)}
            <button type="button" role="radio" aria-checked={m.level === l.id}
              class="level" class:level--on={m.level === l.id}
              onclick={() => appearance.setMotion({ level: l.id })}>
              <span class="level-head"><span class="level-radio" aria-hidden="true"></span><span class="level-name">{l.label}</span></span>
              <span class="level-desc">{l.desc}</span>
            </button>
          {/each}
        </div>
      </div>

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
    </div>
  </div>

  <!-- ── Navigation ───────────────────────────────────────────────────────── -->
  <div class="group">
    <h3 class="group-title">Navigation</h3>
    <div class="group-body">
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
    </div>
  </div>

  <!-- ── Fenêtres et menus ────────────────────────────────────────────────── -->
  <div class="group">
    <h3 class="group-title">Fenêtres et menus</h3>
    <div class="group-body">
      <MotionOption label="Ouverture des fenêtres" options={SURFACES} value={m.modal}
        onpick={(v) => appearance.setMotion({ modal: v })}
        limited={m.modal !== r.modal} limitedNote={levelNote}
        hint="Informations, commande FFmpeg, erreurs, renommage, choix de pistes, raccourcis." />

      <MotionOption label="Ouverture des menus contextuels" options={SURFACES} value={m.menu}
        onpick={(v) => appearance.setMotion({ menu: v })}
        limited={m.menu !== r.menu} limitedNote={levelNote}
        hint="Clic droit sur un fichier, sous-menus compris." />
    </div>
  </div>

  <!-- ── Retours visuels ──────────────────────────────────────────────────── -->
  <div class="group">
    <h3 class="group-title">Retours visuels</h3>
    <div class="group-body">
      <MotionOption label="Effets de survol" options={onOff("Animés", "Instantanés")} value={m.hover}
        onpick={(v) => appearance.setMotion({ hover: v })}
        limited={m.hover !== r.hover} limitedNote={levelNote}
        hint="Transition de couleur des boutons, lignes et liens, ou changement immédiat." />

      <MotionOption label="Mise en évidence après une recherche" options={HIT_STYLES} value={m.hit}
        onpick={(v) => { appearance.setMotion({ hit: v }); previewHit(); }}
        limited={m.hit !== r.hit} limitedNote={levelNote}>
        {#snippet extra()}
          <span class="sub-label">Durée</span>
          <div class="seg" role="group" aria-label="Durée de la mise en évidence">
            {#each HIT_DURATIONS as d (d.id)}
              <button type="button" class="seg-btn" class:seg-btn--on={m.hitDuration === d.id} aria-pressed={m.hitDuration === d.id}
                onclick={() => { appearance.setMotion({ hitDuration: d.id }); previewHit(); }}>
                {d.label} <span class="seg-hint">{d.hint}</span>
              </button>
            {/each}
          </div>
          <div class="hit-row">
            <span class="hit-sample" bind:this={hitEl}>Chemin vers ffmpeg.exe</span>
            <button type="button" class="act" onclick={previewHit}><Play size={12} /> Tester</button>
          </div>
          <p class="opt-hint">Contour affiché autour du réglage trouvé quand on ouvre un résultat de la recherche des paramètres.</p>
        {/snippet}
      </MotionOption>
    </div>
  </div>

  <!-- ── Listes ───────────────────────────────────────────────────────────── -->
  <div class="group">
    <h3 class="group-title">Listes</h3>
    <div class="group-body">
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
          <div class="hit-row">
            <button type="button" class="act" onclick={listAdd}><Plus size={12} /> Ajouter</button>
            <button type="button" class="act" onclick={listRemove}><Minus size={12} /> Retirer</button>
            <button type="button" class="act" onclick={listShuffle}><Shuffle size={12} /> Mélanger</button>
          </div>
        {/snippet}
      </MotionOption>
    </div>
  </div>

  <!-- ── Progression et activité ──────────────────────────────────────────── -->
  <div class="group">
    <h3 class="group-title">Progression et activité</h3>
    <div class="group-body">
      <MotionOption label="Barres de progression" options={onOff("Fluides", "Instantanées")} value={m.progress}
        onpick={(v) => appearance.setMotion({ progress: v })}
        limited={m.progress !== r.progress} limitedNote={levelNote}>
        {#snippet extra()}
          <div class="hit-row">
            <span class="demo-bar" aria-hidden="true"><span class="bar-fill demo-bar-fill" style="width: {demoPct}%"></span></span>
            <button type="button" class="act" onclick={previewProgress}><Play size={12} /> Tester</button>
          </div>
          <p class="opt-hint">Largeur animée à chaque mise à jour, ou saut direct. « Instantanées » épargne le processeur si l'encodage envoie des mises à jour très fréquentes.</p>
        {/snippet}
      </MotionOption>

      <MotionOption label="Indicateurs pulsants" options={onOff("Activés", "Désactivés")} value={m.pulse}
        onpick={(v) => appearance.setMotion({ pulse: v })}
        limited={m.pulse !== r.pulse} limitedNote={levelNote}>
        {#snippet extra()}
          <div class="hit-row">
            <span class="dot dot-pulse" aria-hidden="true"></span>
            <span class="opt-hint pulse-hint">Point d'état de la barre du haut et du bandeau de progression pendant un encodage.</span>
          </div>
        {/snippet}
      </MotionOption>
    </div>
  </div>

  <!-- ── Notifications ────────────────────────────────────────────────────── -->
  <div class="group">
    <h3 class="group-title">Notifications</h3>
    <p class="group-desc">Animations des bulles de notification. Position, durée, largeur et comportement restent dans Paramètres › Notifications.</p>
    <div class="group-body">
      <MotionOption label="Animation d'entrée" options={ENTERS} value={prefs.enter}
        onpick={(v) => { appearance.setToast({ enter: v }); previewToast(); }}
        limited={toastLimited(prefs.enter)} limitedNote={levelNote} />

      <MotionOption label="Animation de sortie" options={EXITS} value={prefs.exit}
        onpick={(v) => { appearance.setToast({ exit: v }); previewToast(); }}
        limited={toastLimited(prefs.exit)} limitedNote={levelNote} />

      <div class="actions">
        <button type="button" class="act" onclick={previewToast}><Play size={12} /> Aperçu</button>
        <button type="button" class="act" onclick={testAllToasts}><BellRing size={12} /> Tester les 4 types</button>
      </div>
    </div>
  </div>

  <button type="button" class="act act--wide" onclick={resetAll}>
    <RotateCcw size={12} /> Réinitialiser les animations
  </button>
</section>

<style>
  .content-section { padding: 28px 32px; display: flex; flex-direction: column; gap: 16px; }
  .section-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 4px; padding-bottom: 20px; border-bottom: 1px solid var(--color-border); }
  .section-title { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); letter-spacing: -0.02em; margin: 0 0 6px; }
  .section-desc { font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.6; max-width: 420px; margin: 0; }

  /* Cartes de groupe, comme les blocs de l'onglet Encodage. */
  .group { display: flex; flex-direction: column; gap: 6px; padding: 18px 20px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
  .group-title { display: flex; align-items: center; gap: 9px; margin: 0; font-size: var(--fs-md); font-weight: 600; letter-spacing: -0.01em; color: var(--color-text); }
  .group-title::before { content: ""; width: 3px; height: 14px; border-radius: 1px; background: var(--color-accent); }
  .group-desc { margin: 0 0 4px; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .group-body { display: flex; flex-direction: column; margin-top: 8px; }
  .group-body > :global(* + *) { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--color-border); }

  .field-label, .sub-label { display: block; margin-bottom: 8px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); }
  .sub-label { margin: 14px 0 6px; font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  .opt-hint { margin: 8px 0 0; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  /* Niveau : trois options radio sous forme de cartes. */
  .levels { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .level {
    display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 12px 14px; text-align: left;
    color: var(--color-subtext); background: var(--color-field, var(--color-surface));
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .level:hover { border-color: var(--color-subtext2); color: var(--color-text); }
  .level--on, .level--on:hover { color: var(--color-text); border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 7%, var(--color-surface)); }
  .level-head { display: inline-flex; align-items: center; gap: 8px; }
  .level-radio { position: relative; width: 14px; height: 14px; flex-shrink: 0; border-radius: 50%; border: 1.5px solid var(--color-border2); transition: border-color calc(0.12s * var(--motion-scale, 1)); }
  .level--on .level-radio { border-color: var(--color-accent); }
  .level--on .level-radio::after { content: ""; position: absolute; inset: 2px; border-radius: 50%; background: var(--color-accent); }
  .level-name { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .level-desc { font-size: var(--fs-xs); line-height: 1.5; }
  @media (max-width: 640px) { .levels { grid-template-columns: minmax(0, 1fr); } }

  .warn { margin: 10px 0 0; padding: 9px 12px; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-text); background: color-mix(in srgb, var(--color-warning) 9%, var(--color-surface)); border: 1px solid color-mix(in srgb, var(--color-warning) 35%, var(--color-border)); border-left-width: 3px; border-radius: var(--radius-sm); }

  /* Choix segmentés de la durée (le reste vient de MotionOption). */
  .seg { display: inline-flex; flex-wrap: wrap; align-self: flex-start; gap: 2px; padding: 3px; background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border); border-radius: var(--radius-md); }
  .seg-btn {
    padding: 5px 12px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); font-weight: 500; white-space: nowrap;
    color: var(--color-subtext); background: transparent; border: 1px solid transparent; border-radius: var(--radius-sm); cursor: pointer;
    transition: color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn:hover { color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 8%, transparent); }
  .seg-btn--on, .seg-btn--on:hover { color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 16%, var(--color-surface)); border-color: color-mix(in srgb, var(--color-accent) 45%, transparent); }
  .seg-hint { margin-left: 4px; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); opacity: 0.6; }

  /* Aperçus. */
  .list-demo { display: flex; gap: 16px; margin-top: 12px; }
  .list-demo-col { flex: 1 1 0; min-width: 0; max-width: 220px; }
  .demo-list { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
  .demo-item, .demo-table td { padding: 4px 10px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border); border-radius: var(--radius-xs); }
  /* Neutralise les règles globales `tbody tr` du tableau de fichiers (hauteur fixe, animation d'entrée). */
  .demo-table tr { height: auto; max-height: none; animation: none; }
  .demo-table td { overflow: visible; white-space: normal; }
  .demo-table { width: 100%; margin-top: 4px; border-collapse: separate; border-spacing: 0 3px; }
  .hit-row { display: flex; align-items: center; gap: 12px; margin-top: 12px; }
  .hit-sample { padding: 5px 10px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border); border-radius: var(--radius-xs); }
  .demo-bar { flex: 1 1 0; max-width: 260px; height: 6px; overflow: hidden; background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border); border-radius: 999px; }
  .demo-bar-fill { display: block; height: 100%; background: var(--color-accent); border-radius: 999px; transition: width calc(0.3s * var(--motion-scale, 1)) ease; }
  .dot { width: 6px; height: 6px; flex-shrink: 0; border-radius: 50%; background: var(--color-accent); }
  .dot-pulse { animation: pulse 1.8s ease-in-out infinite; }
  @keyframes pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.4; transform: scale(0.8); } }
  .pulse-hint { margin: 0; }

  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .act {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    padding: 6px 12px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); font-weight: 500;
    color: var(--color-subtext); background: transparent;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
    white-space: nowrap; transition: border-color calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .act:hover { border-color: var(--color-accent); color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 7%, transparent); }
  .act--wide { width: 100%; white-space: normal; }
</style>
