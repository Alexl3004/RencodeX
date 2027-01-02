<!-- MotionTab.svelte — Paramètres › Animations (ex-carte « Animations » de Paramètres › Apparence).
     État et niveau en tête, puis deux panneaux : en général (avec le cadre d'essai, commun) · effet par effet.
     Le niveau global (Toutes / Réduites / Aucune) plafonne tout ; une ligne « limitée » le signale.
     Même mécanique qu'avant : appearance.setMotion() assainit, applique sur <html> et persiste (export/import de
     config « Thème & apparence » et réinitialisation de l'apparence inclus).
     Les titres de groupe et de ligne servent d'ancres à la recherche (settingsIndex.ts). -->
<script lang="ts">
  import { tick } from "svelte";
  import { Play } from "@lucide/svelte";
  import { listAnimate } from "#lib/actions/listAnimate";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { hitDurationMs, hitStyle } from "#lib/motion";
  import {
    type MotionLevel, type MotionSpeed, type SurfaceAnim, type HitStyle, type HitDuration, type ListAnim, type ListDuration,
  } from "#lib/stores/appearance/motionModel";
  import { Button, Segmented } from "#components/base";
  import ServiceHeader from "./service/ServiceHeader.svelte";
  import ServicePage from "./service/ServicePage.svelte";
  import ServiceFoot from "./service/ServiceFoot.svelte";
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
  const LEVELS: { id: MotionLevel; label: string }[] = [
    { id: "full",    label: "Toutes" },
    { id: "reduced", label: "Réduites" },
    { id: "none",    label: "Aucune" },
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
    m.level === "none" ? "Coupé par « Aucune », en haut à droite" : "Limité par « Réduites » : fondu ou rien",
  );

  // ── État en tête ───────────────────────────────────────────────────────────
  // Familles réellement animées (après plafond du niveau).
  const fams = $derived([r.smoothScroll, r.modal !== "none", r.menu !== "none", r.hover, r.hit !== "none", r.table !== "none", r.list !== "none", r.progress]);
  const on = $derived(osBlocks ? 0 : fams.filter(Boolean).length);
  const title = $derived(
    osBlocks ? "Windows coupe les animations" : on === 0 ? "Aucune animation" : m.level === "reduced" ? "Animations réduites"
    : on === fams.length ? "Toutes les animations sont actives" : `${on} animation${on > 1 ? "s" : ""} sur ${fams.length} ${on > 1 ? "sont actives" : "est active"}`);
  const detail = $derived(m.level === "none" ? "Tout est instantané, ce qui allège aussi le processeur" : m.level === "reduced" ? "Fondus seulement, sans glissement ni zoom" : `Vitesse ${(SPEEDS.find((s) => s.id === m.speed)?.label ?? "").toLowerCase()}. ${m.os === "always" ? "Le réglage de Windows est ignoré." : osReduced ? "Le réglage de Windows est suivi." : "Windows les autorise."}`);

  // ── Cadre d'essai, commun à tous les effets ────────────────────────────────
  type Effect = "modal" | "menu" | "table" | "list" | "hit" | "progress";
  const EFFECTS: Record<Effect, string> = {
    modal: "Ouverture des fenêtres", menu: "Ouverture des menus", table: "File d'attente", list: "Listes des paramètres",
    hit: "Réglage trouvé par la recherche", progress: "Barres de progression",
  };
  let shown = $state<Effect>("modal");
  /** Rejoue l'entrée d'une fenêtre ou d'un menu : le contenu est recréé. */
  let plays = $state(0);
  let items = $state([1, 2, 3]);
  let pct = $state(35);
  let hitEl = $state<HTMLElement | null>(null);
  let hitTimer: ReturnType<typeof setTimeout> | undefined;

  async function play(e: Effect) {
    shown = e;
    await tick();
    if (e === "modal" || e === "menu") plays++;
    else if (e === "table" || e === "list") requestAnimationFrame(() => { items = [...items.slice(1), items[0]!]; });
    else if (e === "progress") pct = pct >= 85 ? 10 : pct + 30;
    else playHit();
  }
  function playHit() {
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
</script>

<ServicePage label="Animations">
  {#snippet header()}
    <ServiceHeader {title} {detail} instant color="var(--color-{osBlocks ? 'warning' : on ? 'success' : 'subtext'})"
      alert={osBlocks ? { title: "Désactivées dans Windows.", text: "Paramètres › Accessibilité › Effets visuels › Effets d'animation. « Toujours animer » les active malgré ce réglage.", tone: "warning" } : null}>
      {#snippet mark()}<Play class="ico" />{/snippet}
      {#snippet actions()}<Segmented label="Niveau d'animation" options={LEVELS} value={m.level} onchange={(v) => appearance.setMotion({ level: v })} /><Button variant="secondary" title="Rétablit le niveau, la vitesse et chaque réglage" onclick={() => appearance.resetMotion()}>Valeurs par défaut</Button>{/snippet}
      {#snippet alertActions()}<Button variant="secondary" size="sm" onclick={() => appearance.setMotion({ os: "always" })}>Toujours animer</Button>{/snippet}
    </ServiceHeader>
  {/snippet}

  <ServiceGrid>
    <ServicePanel title="En général" note="Le choix en haut à droite passe avant tout le reste">
      <MotionOption label="Vitesse" segmented options={SPEEDS.map(({ id, label }) => ({ id, label }))} value={m.speed} onpick={(v) => appearance.setMotion({ speed: v })}
        limited={m.level === "none"} limitedNote={levelNote} hint="Pour toutes les animations" />
      <MotionOption label="Réglage de Windows" options={OS_CHOICES} value={m.os} onpick={(v) => appearance.setMotion({ os: v })}
        hint="« Suivre » coupe tout si Windows réduit les animations" />
      <MotionOption label="Défilement fluide" value={m.smoothScroll} onpick={(v: boolean) => appearance.setMotion({ smoothScroll: v })}
        limited={m.smoothScroll !== r.smoothScroll} limitedNote={levelNote} hint="File et paramètres" />
      <MotionOption label="Effets de survol" value={m.hover} onpick={(v: boolean) => appearance.setMotion({ hover: v })}
        limited={m.hover !== r.hover} limitedNote={levelNote} hint="Couleur des boutons, lignes et liens" />
      <MotionOption label="Barres de progression fluides" value={m.progress} onpick={(v: boolean) => { appearance.setMotion({ progress: v }); void play("progress"); }}
        limited={m.progress !== r.progress} limitedNote={levelNote} hint="Coupé : saut direct, ce qui épargne le processeur" />
      <div class="stage" aria-hidden="true">
        {#if shown === "modal" || shown === "menu"}
          {#key plays}<div class="stage-box" data-surface={shown}>{EFFECTS[shown]}</div>{/key}
        {:else if shown === "hit"}
          <div class="stage-box" bind:this={hitEl}>{EFFECTS.hit}</div>
        {:else if shown === "progress"}
          <span class="stage-bar"><span class="bar-fill stage-fill" style:width="{pct}%"></span></span>
        {:else if shown === "table"}
          <table class="stage-list"><tbody use:listAnimate={{ table: true, add: false }}>{#each items as n (n)}<tr><td>Fichier {n}</td></tr>{/each}</tbody></table>
        {:else}
          <ul class="stage-list" use:listAnimate>{#each items as n (n)}<li>Élément {n}</li>{/each}</ul>
        {/if}
      </div>
      <ServiceFoot note="Essai : {EFFECTS[shown].toLowerCase()}" />
    </ServicePanel>

    <ServicePanel title="Effet par effet" note="« Essayer » le joue dans le cadre de gauche">
      <MotionOption label={EFFECTS.modal} options={SURFACES} value={m.modal} onpick={(v) => appearance.setMotion({ modal: v })} ontry={() => play("modal")}
        limited={m.modal !== r.modal} limitedNote={levelNote} hint="Informations, erreurs, choix de pistes" />
      <MotionOption label={EFFECTS.menu} options={SURFACES} value={m.menu} onpick={(v) => appearance.setMotion({ menu: v })} ontry={() => play("menu")}
        limited={m.menu !== r.menu} limitedNote={levelNote} hint="Clic droit et sous-menus" />
      <MotionOption label={EFFECTS.table} options={LIST_STYLES} value={m.table} onpick={(v) => appearance.setMotion({ table: v })} ontry={() => play("table")}
        limited={m.table !== r.table} limitedNote={levelNote} hint="Retrait, tri et filtre"
        help="Fondu : la ligne s'efface sur place. Glissement : les autres lignes se déplacent aussi, à éviter avec de très longues listes." />
      <MotionOption label={EFFECTS.list} options={LIST_STYLES} value={m.list} onpick={(v) => appearance.setMotion({ list: v })} ontry={() => play("list")}
        limited={m.list !== r.list} limitedNote={levelNote} hint="Ajout, retrait et ordre" help="Exclusions, sources, règles… Glissement : léger zoom et déplacement des voisins." />
      <MotionOption label="Durée dans les listes" options={LIST_DURATIONS} value={m.listDuration} onpick={(v) => appearance.setMotion({ listDuration: v })} ontry={() => play("list")}
        hint="Multipliée par la vitesse" />
      <MotionOption label={EFFECTS.hit} options={HIT_STYLES} value={m.hit} onpick={(v) => appearance.setMotion({ hit: v })} ontry={() => play("hit")}
        limited={m.hit !== r.hit} limitedNote={levelNote} hint="Contour qui attire l'œil" />
      <MotionOption label="Durée de ce contour" options={HIT_DURATIONS} value={m.hitDuration} onpick={(v) => appearance.setMotion({ hitDuration: v })} ontry={() => play("hit")} />
    </ServicePanel>
  </ServiceGrid>
</ServicePage>

<style>
  /* Hauteur fixe : changer d'effet ne déplace rien. */
  .stage { flex: none; display: grid; place-items: center; height: calc(var(--ctl-h-lg) * 3); margin: var(--sp-4) 0 var(--sp-5); overflow: hidden; background: var(--color-layer-0); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .stage-box { padding: var(--sp-5) var(--sp-7); font-size: var(--fs-body-lg); color: var(--color-text); background: var(--color-layer-2); border: 1px solid var(--color-border2); border-radius: var(--r-card); }
  .stage-bar { width: 60%; height: var(--sp-3); overflow: hidden; background: var(--color-track); border-radius: var(--radius-full); }
  .stage-fill { display: block; height: 100%; background: var(--color-accent-fill); border-radius: var(--radius-full); transition: width var(--dur-progress) linear; }
  .stage-list { width: 60%; margin: 0; padding: 0; list-style: none; border-collapse: collapse; font-size: var(--fs-sm); color: var(--color-text); }
  .stage-list li, .stage-list td { padding: var(--sp-2) var(--sp-4); }
  /* Neutralise les règles globales `tbody tr` du tableau de fichiers (hauteur fixe, animation d'entrée). */
  .stage-list tr { height: auto; max-height: none; animation: none; }
</style>
