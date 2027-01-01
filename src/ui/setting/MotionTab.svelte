<!-- MotionTab.svelte — Paramètres › Animations (ex-carte « Animations » de Paramètres › Apparence).
     État en tête, puis trois panneaux : général · fenêtres et retours visuels · listes, chacun avec son essai.
     Le niveau global (Complet / Réduit / Aucun) plafonne tout ; une ligne « limitée » le signale.
     Même mécanique qu'avant : appearance.setMotion() assainit, applique sur <html> et persiste (export/import de
     config « Thème & apparence » et réinitialisation de l'apparence inclus).
     Les titres de groupe et de ligne servent d'ancres à la recherche (settingsIndex.ts). -->
<script lang="ts">
  import { Play } from "@lucide/svelte";
  import { listAnimate } from "#lib/actions/listAnimate";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { hitDurationMs, hitStyle } from "#lib/motion";
  import {
    type MotionLevel, type MotionSpeed, type SurfaceAnim, type HitStyle, type HitDuration, type ListAnim, type ListDuration,
  } from "#lib/stores/appearance/motionModel";
  import { Button } from "#components/base";
  import ServiceHeader from "./service/ServiceHeader.svelte";
  import ServicePage from "./service/ServicePage.svelte";
  import ServiceGrid from "./service/ServiceGrid.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";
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
    { id: "full",    label: "Complet", desc: "Toutes les animations, selon les réglages de cette page." },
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

  // ── Plafond du niveau : une ligne est « limitée » si la valeur appliquée diffère du choix ──
  const levelNote = $derived(
    m.level === "none" ? "Coupé par le niveau « Aucun »." : "Limité par le niveau « Réduit » (remplacé par un fondu ou désactivé).",
  );
  const levelDesc = $derived(LEVELS.find((l) => l.id === m.level)?.desc);

  // ── État en tête ───────────────────────────────────────────────────────────
  // Familles réellement animées (après plafond du niveau).
  const fams = $derived([r.smoothScroll, r.modal !== "none", r.menu !== "none", r.hover, r.hit !== "none", r.table !== "none", r.list !== "none", r.progress]);
  const on = $derived(osBlocks ? 0 : fams.filter(Boolean).length);
  const title = $derived(
    osBlocks ? "Windows coupe les animations" : on === 0 ? "Les animations sont coupées" : m.level === "reduced" ? "Les animations sont réduites"
    : on === fams.length ? "Toutes les animations sont actives" : `${on} animation${on > 1 ? "s" : ""} sur ${fams.length} ${on > 1 ? "sont actives" : "est active"}`);
  const detail = $derived(`Vitesse ${(SPEEDS.find((s) => s.id === m.speed)?.label ?? "").toLowerCase()}. ${m.os === "always" ? "Le réglage de Windows est ignoré." : osReduced ? "Le réglage de Windows est suivi." : "Windows les autorise."}`);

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

<ServicePage label="Animations">
  {#snippet header()}
    <ServiceHeader {title} {detail} color="var(--color-{osBlocks ? 'warning' : on ? 'success' : 'subtext'})"
      alert={osBlocks ? { title: "Désactivées dans Windows.", text: "Paramètres › Accessibilité › Effets visuels › Effets d'animation. « Toujours animer » les active malgré ce réglage.", tone: "warning" } : null}>
      {#snippet mark()}<Play class="ico" />{/snippet}
      {#snippet actions()}<Button variant="secondary" title="Rétablit le niveau, la vitesse et chaque réglage" onclick={() => appearance.resetMotion()}>Valeurs par défaut</Button>{/snippet}
      {#snippet alertActions()}<Button variant="secondary" size="sm" onclick={() => appearance.setMotion({ os: "always" })}>Toujours animer</Button>{/snippet}
    </ServiceHeader>
  {/snippet}

  <ServiceGrid cols="third">
    <ServicePanel title="Général" note="Le niveau plafonne tous les autres réglages">
      <MotionOption label="Niveau d'animation" options={LEVELS} value={m.level} onpick={(v) => appearance.setMotion({ level: v })} hint={levelDesc} />
      <MotionOption label="Vitesse globale" segmented options={SPEEDS.map(({ id, label }) => ({ id, label }))} value={m.speed} onpick={(v) => appearance.setMotion({ speed: v })}
        limited={m.level === "none"} limitedNote="Sans effet au niveau « Aucun »." hint="Durée des transitions : ×0,8, ×1 ou ×1,6" />
      <MotionOption label="Réglage de Windows" options={OS_CHOICES} value={m.os} onpick={(v) => appearance.setMotion({ os: v })}
        hint="« Suivre Windows » coupe tout si Windows réduit les animations" />
      <MotionOption label="Barres de progression" value={m.progress} onpick={(v: boolean) => appearance.setMotion({ progress: v })}
        limited={m.progress !== r.progress} limitedNote={levelNote} hint="Fluides. Coupé : saut direct, ce qui épargne le processeur." />
      <div class="demo-row">
        <span class="demo-bar" aria-hidden="true"><span class="bar-fill demo-bar-fill" style="width: {demoPct}%"></span></span>
        <Button variant="secondary" onclick={previewProgress} aria-label="Tester la barre de progression">Tester</Button>
      </div>
    </ServicePanel>

    <ServicePanel title="Fenêtres et retours visuels">
      <MotionOption label="Défilement fluide" value={m.smoothScroll} onpick={(v: boolean) => appearance.setMotion({ smoothScroll: v })}
        limited={m.smoothScroll !== r.smoothScroll} limitedNote={levelNote} hint="File, recherche dans les paramètres, éditeur de thème" />
      <MotionOption label="Ouverture des fenêtres" options={SURFACES} value={m.modal} onpick={(v) => appearance.setMotion({ modal: v })}
        limited={m.modal !== r.modal} limitedNote={levelNote} hint="Informations, erreurs, renommage, choix de pistes…" />
      <MotionOption label="Ouverture des menus" options={SURFACES} value={m.menu} onpick={(v) => appearance.setMotion({ menu: v })}
        limited={m.menu !== r.menu} limitedNote={levelNote} hint="Clic droit et sous-menus" />
      <MotionOption label="Effets de survol" value={m.hover} onpick={(v: boolean) => appearance.setMotion({ hover: v })}
        limited={m.hover !== r.hover} limitedNote={levelNote} hint="Couleur des boutons, lignes et liens. Coupé : changement immédiat." />
      <MotionOption label="Mise en évidence" options={HIT_STYLES} value={m.hit} onpick={(v) => { appearance.setMotion({ hit: v }); previewHit(); }}
        limited={m.hit !== r.hit} limitedNote={levelNote} hint="Contour du réglage trouvé par la recherche" />
      <MotionOption label="Durée de la mise en évidence" options={HIT_DURATIONS} value={m.hitDuration}
        onpick={(v) => { appearance.setMotion({ hitDuration: v }); previewHit(); }} />
      <div class="demo-row">
        <span class="hit-sample" bind:this={hitEl}>Chemin vers ffmpeg.exe</span>
        <Button variant="secondary" onclick={previewHit} aria-label="Tester la mise en évidence">Tester</Button>
      </div>
    </ServicePanel>

    <ServicePanel title="Listes">
      <MotionOption label="Tableau de fichiers" options={LIST_STYLES} value={m.table} onpick={(v) => appearance.setMotion({ table: v })}
        limited={m.table !== r.table} limitedNote={levelNote} hint="Retrait, tri, filtre, ordre"
        help="Fondu : la ligne s'efface sur place. Glissement : les autres lignes se déplacent aussi, à éviter avec de très longues listes." />
      <MotionOption label="Listes des paramètres" options={LIST_STYLES} value={m.list} onpick={(v) => appearance.setMotion({ list: v })}
        limited={m.list !== r.list} limitedNote={levelNote} hint="Ajout, retrait, ordre" help="Exclusions, sources, règles… Glissement : léger zoom et déplacement des voisins." />
      <MotionOption label="Durée des animations de listes" options={LIST_DURATIONS} value={m.listDuration} onpick={(v) => appearance.setMotion({ listDuration: v })}
        hint="Multipliée par la vitesse globale" />
      <div class="list-demo">
        <ul class="demo-list" aria-label="Exemple de liste" use:listAnimate>
          {#each listDemo as n (n)}<li class="demo-item">Élément {n}</li>{/each}
        </ul>
        <div class="demo-list">
          <table class="demo-table" aria-label="Exemple de tableau"><tbody use:listAnimate={{ table: true, add: false }}>
            {#each listDemo as n (n)}<tr><td>Ligne {n}</td></tr>{/each}
          </tbody></table>
        </div>
      </div>
      <div class="demo-acts">
        <Button variant="secondary" onclick={listAdd}>Ajouter</Button>
        <Button variant="secondary" onclick={listRemove}>Retirer</Button>
        <Button variant="secondary" onclick={listShuffle}>Mélanger</Button>
      </div>
    </ServicePanel>
  </ServiceGrid>
</ServicePage>

<style>
  .demo-row { display: flex; align-items: center; gap: var(--sp-5); min-height: calc(var(--ctl-h-lg) + var(--sp-2)); padding: var(--sp-4) 0; border-top: 1px solid var(--color-border); }
  .hit-sample { flex: 1 1 0; min-width: 0; padding: var(--sp-3) var(--sp-4); font-size: var(--fs-sm); color: var(--color-text); background: var(--color-field); border: 1px solid var(--color-border); border-radius: var(--r-ctl); }
  .demo-bar { flex: 1 1 0; height: var(--sp-3); overflow: hidden; background: var(--color-track); border-radius: var(--radius-full); }
  .demo-bar-fill { display: block; height: 100%; background: var(--color-accent-fill); border-radius: var(--radius-full); transition: width calc(0.3s * var(--motion-scale, 1)) ease; }
  .list-demo { flex: 1 1 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-5); min-height: calc(var(--ctl-h-lg) * 4); }
  .demo-list { display: flex; flex-direction: column; margin: 0; padding: var(--sp-3); overflow-y: auto; list-style: none; background: var(--color-layer-0); border: 1px solid var(--color-border); border-radius: var(--r-ctl); }
  .demo-item, .demo-table td { flex: none; padding: var(--sp-2) var(--sp-4); font-size: var(--fs-sm); color: var(--color-text); }
  /* Neutralise les règles globales `tbody tr` du tableau de fichiers (hauteur fixe, animation d'entrée). */
  .demo-table tr { height: auto; max-height: none; animation: none; }
  .demo-table td { overflow: visible; white-space: normal; }
  .demo-table { width: 100%; border-collapse: collapse; }
  .demo-acts { display: flex; flex-wrap: wrap; gap: var(--sp-3); margin-top: var(--sp-5); }
</style>
