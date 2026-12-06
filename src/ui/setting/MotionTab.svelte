<!-- MotionTab.svelte — Paramètres › Animations (ex-carte « Animations » de Paramètres › Apparence).
     Page à part, rangée par familles, tout déplié (plus de repli « Réglages par famille ») :
       Chiffres clés → Général (niveau · vitesse · Windows) → Défilement | Fenêtres et menus
       → Retours visuels | Progression et activité → Listes (démo, pleine largeur) → Réinitialisation.
     Le niveau global (Complet / Réduit / Aucun) plafonne tout ; une ligne « limitée » le signale.
     Même mécanique qu'avant : appearance.setMotion() assainit, applique sur <html> et persiste (export/import de
     config « Thème & apparence » et réinitialisation de l'apparence inclus).
     Les titres de groupe et de ligne servent d'ancres à la recherche (settingsIndex.ts). -->
<script lang="ts">
  import { RotateCcw, Play, Plus, Minus, Shuffle } from "@lucide/svelte";
  import { listAnimate } from "#lib/actions/listAnimate";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { hitDurationMs, hitStyle } from "#lib/motion";
  import {
    type MotionLevel, type MotionSpeed, type SurfaceAnim, type HitStyle, type HitDuration, type ListAnim, type ListDuration,
  } from "#lib/stores/appearance/motionModel";
  import { Button, SettingGrid, SettingGroup, SettingPage, SettingRow, SettingStats, Select } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import { fromSegments } from "#lib/ui/selectModel";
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
  /** Windows coupe actuellement tout (réglage suivi). */
  const osBlocks = $derived(osReduced && m.os === "system");

  // ── Libellés ───────────────────────────────────────────────────────────────
  const LEVELS: { id: MotionLevel; label: string; desc: string }[] = [
    { id: "full",    label: "Complet", desc: "Toutes les animations, selon les réglages ci-dessous." },
    { id: "reduced", label: "Réduit",  desc: "Fondus et retours d'état seulement : plus de glissement, de zoom ni de défilement animé." },
    { id: "none",    label: "Aucun",   desc: "Tout est instantané. Allège aussi le processeur pendant un encodage." },
  ];
  const SPEEDS: { id: MotionSpeed; label: string; hint: string }[] = [
    { id: "fast",   label: "Rapide",  hint: "×0,8" },
    { id: "normal", label: "Normale", hint: "×1" },
    { id: "slow",   label: "Lente",   hint: "×1,6" },
  ];
  const OS_CHOICES = [
    { id: "system", label: "Suivre Windows" },
    { id: "always", label: "Toujours animer" },
  ] as const;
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
  const levelDesc = $derived(LEVELS.find((l) => l.id === m.level)?.desc);

  // ── Chiffres clés ──────────────────────────────────────────────────────────
  const stats = $derived.by((): StatItem[] => {
    const lvl = LEVELS.find((l) => l.id === m.level)?.label ?? m.level;
    const spd = SPEEDS.find((s) => s.id === m.speed);
    // Familles réellement animées (après plafond du niveau) : 8 au total.
    const fams = [r.smoothScroll, r.modal !== "none", r.menu !== "none", r.hover, r.hit !== "none", r.table !== "none", r.list !== "none", r.progress];
    const on = osBlocks ? 0 : fams.filter(Boolean).length;
    return [
      { label: "Niveau", value: lvl, detail: m.level === "full" ? "Toutes les transitions" : m.level === "reduced" ? "Fondus seulement" : "Tout est instantané", tone: m.level === "none" ? "off" : "ok" },
      { label: "Vitesse", value: spd?.label ?? m.speed, detail: `Durées ${spd?.hint ?? ""}`, tone: m.level === "none" ? "off" : "ok" },
      { label: "Réglage de Windows", value: m.os === "system" ? "Suivi" : "Ignoré", detail: osBlocks ? "Coupe actuellement les animations" : m.os === "system" ? "Animations autorisées par Windows" : "Toujours animer", tone: osBlocks ? "warn" : "ok" },
      { label: "Familles animées", value: `${on} / ${fams.length}`, detail: on === fams.length ? "Toutes actives" : on === 0 ? "Aucune" : "Certaines coupées ou limitées", tone: on === 0 ? "off" : "ok" },
    ];
  });

  // ── Aperçus ────────────────────────────────────────────────────────────────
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

  // Listes : mêmes animations que le tableau et les listes de réglages.
  let listDemo = $state([1, 2, 3, 4]);
  let listN = 4;
  const listAdd = () => { listDemo = [...listDemo.slice(0, 1), ++listN, ...listDemo.slice(1)]; };
  const listRemove = () => { if (listDemo.length > 1) listDemo = listDemo.slice(1); };
  const listShuffle = () => { listDemo = [...listDemo].sort(() => Math.random() - 0.5); };

  let demoPct = $state(35);
  function previewProgress() {
    demoPct = demoPct >= 85 ? 10 : demoPct + 30;
  }
</script>

<SettingPage
  heading
  title="Animations"
  description="Transitions, survols, défilement et indicateurs. Réduisez-les si l'interface vous paraît lente ou si l'encodage sollicite trop le processeur."
  nav
>
  <SettingStats items={stats} label="Animations" />

  <SettingGrid>
    <!-- Général : le niveau plafonne toutes les familles ci-dessous. -->
    <SettingGroup boxed wide title="Général" description="Le niveau s'applique à toute l'application ; les familles ci-dessous l'affinent.">
      <SettingRow title="Niveau d'animation" description={levelDesc}>
        <Select size="sm" class="w-48" aria-label="Niveau d'animation" options={fromSegments(LEVELS)} value={m.level}
          onchange={(v) => appearance.setMotion({ level: v })} />
      </SettingRow>

      <MotionOption label="Vitesse globale" options={SPEEDS} value={m.speed}
        onpick={(v) => appearance.setMotion({ speed: v })}
        limited={m.level === "none"} limitedNote="Sans effet au niveau « Aucun »."
        hint="Multiplie la durée de toutes les transitions (Rapide ×0,8 · Lente ×1,6)." />

      <MotionOption label="Réglage de Windows" options={OS_CHOICES} value={m.os}
        onpick={(v) => appearance.setMotion({ os: v })}
        hint={osBlocks ? undefined : "« Suivre Windows » coupe les animations si Windows est réglé sur « Réduire les animations »."}>
        {#snippet extra()}
          {#if osBlocks}
            <p class="warn" role="status">
              Windows désactive actuellement les animations (Paramètres › Accessibilité › Effets visuels › Effets d'animation) :
              toutes les animations de cette page sont donc coupées. Choisissez « Toujours animer » pour les activer malgré ce réglage.
            </p>
          {/if}
        {/snippet}
      </MotionOption>
    </SettingGroup>

    <SettingGroup boxed title="Défilement">
      <MotionOption label="Défilement fluide" options={onOff("Activé", "Désactivé")} value={m.smoothScroll}
        onpick={(v) => appearance.setMotion({ smoothScroll: v })}
        limited={m.smoothScroll !== r.smoothScroll} limitedNote={levelNote}
        hint="Liste de fichiers (ligne sélectionnée), recherche dans les paramètres, éditeur de thème." />
    </SettingGroup>

    <SettingGroup boxed title="Fenêtres et menus">
      <MotionOption label="Ouverture des fenêtres" options={SURFACES} value={m.modal}
        onpick={(v) => appearance.setMotion({ modal: v })}
        limited={m.modal !== r.modal} limitedNote={levelNote}
        hint="Informations, commande FFmpeg, erreurs, renommage, choix de pistes, raccourcis." />
      <MotionOption label="Ouverture des menus contextuels" options={SURFACES} value={m.menu}
        onpick={(v) => appearance.setMotion({ menu: v })}
        limited={m.menu !== r.menu} limitedNote={levelNote}
        hint="Clic droit sur un fichier, sous-menus compris." />
    </SettingGroup>

    <SettingGroup boxed title="Retours visuels">
      <MotionOption label="Effets de survol" options={onOff("Animés", "Instantanés")} value={m.hover}
        onpick={(v) => appearance.setMotion({ hover: v })}
        limited={m.hover !== r.hover} limitedNote={levelNote}
        hint="Transition de couleur des boutons, lignes et liens, ou changement immédiat." />
      <MotionOption label="Mise en évidence après une recherche" options={HIT_STYLES} value={m.hit}
        onpick={(v) => { appearance.setMotion({ hit: v }); previewHit(); }}
        limited={m.hit !== r.hit} limitedNote={levelNote}
        hint="Contour affiché autour du réglage trouvé quand on ouvre un résultat de la recherche des paramètres." />
      <SettingRow title="Durée de la mise en évidence">
        <Select size="sm" class="w-48" aria-label="Durée de la mise en évidence" options={fromSegments(HIT_DURATIONS)} value={m.hitDuration}
          onchange={(v) => { appearance.setMotion({ hitDuration: v }); previewHit(); }} />
        {#snippet below()}
          <div class="demo-row">
            <span class="hit-sample" bind:this={hitEl}>Chemin vers ffmpeg.exe</span>
            <Button size="sm" class="gap-1.5" onclick={previewHit}><Play class="ico" /> Tester</Button>
          </div>
        {/snippet}
      </SettingRow>
    </SettingGroup>

    <SettingGroup boxed title="Progression et activité">
      <MotionOption label="Barres de progression" options={onOff("Fluides", "Instantanées")} value={m.progress}
        onpick={(v) => appearance.setMotion({ progress: v })}
        limited={m.progress !== r.progress} limitedNote={levelNote}
        hint="Largeur animée à chaque mise à jour, ou saut direct. « Instantanées » épargne le processeur si l'encodage envoie des mises à jour très fréquentes.">
        {#snippet extra()}
          <div class="demo-row">
            <span class="demo-bar" aria-hidden="true"><span class="bar-fill demo-bar-fill" style="width: {demoPct}%"></span></span>
            <Button size="sm" class="gap-1.5" onclick={previewProgress}><Play class="ico" /> Tester</Button>
          </div>
        {/snippet}
      </MotionOption>
    </SettingGroup>

    <!-- Listes : pleine largeur, la démo (liste + tableau côte à côte) a besoin de place. -->
    <SettingGroup boxed wide title="Listes">
      <MotionOption label="Tableau de fichiers" options={LIST_STYLES} value={m.table}
        onpick={(v) => appearance.setMotion({ table: v })}
        limited={m.table !== r.table} limitedNote={levelNote}
        hint="Retrait d'une ligne, tri, filtre et réordonnancement. Fondu : la ligne s'efface sur place. Glissement : les autres lignes se déplacent aussi (à éviter avec de très longues listes)." />
      <MotionOption label="Listes des paramètres" options={LIST_STYLES} value={m.list}
        onpick={(v) => appearance.setMotion({ list: v })}
        limited={m.list !== r.list} limitedNote={levelNote}
        hint="Ajout, retrait et réordonnancement d'éléments (exclusions, sources, règles de préréglage…). Glissement : léger zoom et déplacement des voisins." />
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
            <Button size="sm" class="gap-1.5" onclick={listAdd}><Plus class="ico" /> Ajouter</Button>
            <Button size="sm" class="gap-1.5" onclick={listRemove}><Minus class="ico" /> Retirer</Button>
            <Button size="sm" class="gap-1.5" onclick={listShuffle}><Shuffle class="ico" /> Mélanger</Button>
          </div>
        {/snippet}
      </MotionOption>
    </SettingGroup>

    <SettingGroup boxed wide title="Réinitialisation" tone="danger">
      <SettingRow title="Réinitialiser les animations" description="Rétablit le niveau, la vitesse et chaque réglage par famille.">
        <Button size="sm" class="gap-1.5" onclick={() => appearance.resetMotion()}><RotateCcw class="ico" /> Réinitialiser</Button>
      </SettingRow>
    </SettingGroup>
  </SettingGrid>
</SettingPage>

<style>
  .sub-label { display: block; margin: 0 0 6px; font-size: var(--fs-xs); color: var(--color-subtext); }

  .warn { margin: 0; padding: 8px 12px; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-text); background: color-mix(in srgb, var(--color-warning) 9%, var(--color-layer-2)); border: 1px solid color-mix(in srgb, var(--color-warning) 35%, var(--color-border)); border-radius: var(--r-ctl); }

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
  .demo-bar-fill { display: block; height: 100%; background: var(--color-accent-fill); border-radius: 999px; transition: width calc(0.3s * var(--motion-scale, 1)) ease; box-shadow: var(--sh-fill-edge); }
</style>
