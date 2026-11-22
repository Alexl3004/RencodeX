// listAnimate.ts — action Svelte : anime l'ajout, le retrait et le déplacement des enfants d'une
// liste (paquet `@formkit/auto-animate`), en suivant les réglages Paramètres › Apparence › Animations :
//   · niveau « Aucun »   → instantané ;  « Réduit » → fondus seulement (« Glissement » devient « Fondu ») ;
//   · style, durée et vitesse globale → relus à chaque animation, donc appliqués en direct.
// Réglage Windows « animations coupées » : respecté dans le plugin (voir `osReduced`), sauf si
// « Toujours animer » est choisi dans Paramètres › Apparence › Animations.
//
// Usage :  <ul use:listAnimate>            liste classique (retrait en absolu, les voisins se referment)
//          <tbody use:listAnimate={{ table: true, add: false }}>   lignes de tableau
//          <div use:listAnimate={{ queue: true, enter: () => … }}>  file d'attente (lignes ou tuiles en <div>)
//
// File (`queue: true`) : réglage « Lignes du tableau ». Retrait en absolu (les voisines remontent en glissant), voisines
// TOUJOURS déplacées par FLIP sauf « Aucun » / niveau Réduit (c'est ce glissement qui rend un retrait, un tri ou un
// repli lisible) ; « Glissement » ajoute un léger décalage vertical aux lignes retirées (hors repli / dépli). Entrée animée
// seulement quand `enter()` répond vrai (dépli d'un groupe) : l'arrivée d'un lot reste instantanée. Lignes : fondu
// seul pendant un repli / dépli ; voisines : glissement court.
//
// Tableau : un `<tr>` passé en `position: absolute` casserait la mise en page des colonnes. Avec
// `table: true` la ligne retirée s'efface donc sur place ; les lignes suivantes glissent ensuite
// vers le haut (animation « remain »). `add: false` : les lignes apparaissent sans animation d'entrée.
import autoAnimate, { type AutoAnimationPlugin } from "@formkit/auto-animate";
import { appearance } from "#lib/stores/appearance/appearance.svelte";

export interface ListAnimateOptions {
  /** Liste de lignes `<tr>` : retrait sans passage en position absolue, réglage « Tableau de fichiers ». */
  table?: boolean;
  /** `false` : pas d'animation à l'ajout (déjà gérée en CSS). */
  add?: boolean;
  /**
   * `true` : aucune animation (ni ajout, ni retrait, ni déplacement). Modifiable en direct (`update`).
   * Sert aux listes virtualisées : les lignes y sont montées / démontées au défilement, et AutoAnimate
   * les « retiendrait » dans le DOM le temps de les animer.
   */
  disabled?: boolean;
  /** File d'attente : voir l'en-tête. */
  queue?: boolean;
  /** File : `true` pendant un repli / dépli de groupe (entrées et sorties avec décalage vertical). */
  enter?: () => boolean;
}

/** File : fondu des lignes qui entrent / sortent, glissement des voisines (ms, avant la vitesse globale). */
const QUEUE_FADE_MS = 120;
const QUEUE_SHIFT_MS = 160;

// Style (Paramètres › Apparence › Animations › Listes) :
//   none  → rien ;  fade → fondu seulement (ajout / retrait) ;  slide → fondu + déplacement des voisins
//   (+ léger zoom hors tableau). Durée de base et vitesse : `resolvedMotion.listMs` × `scale`.
function makePlugin(ref: { o: ListAnimateOptions }): AutoAnimationPlugin {

  return ((el: Element, action: "add" | "remove" | "remain", newC?: any, oldC?: any) => {
    const o = ref.o;
    const queue = o.queue ?? false;
    const table = (o.table ?? false) && !queue;
    const animateAdd = o.add ?? true;
    const m = appearance.resolvedMotion;
    const style = table || queue ? m.table : m.list;
    // Avec un plugin, AutoAnimate ne regarde plus `prefers-reduced-motion` : on applique ici la même
    // règle que le reste de l'app (Windows animations coupées, sauf « Toujours animer »).
    const osReduced =
      typeof matchMedia === "function" &&
      matchMedia("(prefers-reduced-motion: reduce)").matches &&
      appearance.motion.os !== "always";
    const off = osReduced || style === "none";
    const ms = off ? 0 : Math.round(m.listMs * m.scale);
    const fx = (frames: Keyframe[]) =>
      new KeyframeEffect(el, frames, { duration: ms, easing: "ease-out" });
    const noop = () => fx([{ opacity: 1 }, { opacity: 1 }]);
    const slide = style === "slide";

    // ── File d'attente ──
    if (queue) {
      // Sobre : les lignes qui entrent / sortent font un simple fondu (120 ms × vitesse), sans déplacement ni décalage ;
      // seules les voisines glissent (160 ms × vitesse). « Glissement » ajoute un léger décalage vertical, hors repli.
      const toggling = o.enter?.() ?? false;
      const lift = slide && !toggling && m.level === "full";
      const fadeMs = off ? 0 : Math.round(QUEUE_FADE_MS * m.scale);
      const noop = () => new KeyframeEffect(el, [{ opacity: 1 }, { opacity: 1 }], { duration: 0 });
      if (action === "add") {
        if (!toggling || off) return noop();
        return new KeyframeEffect(el, [{ opacity: 0 }, { opacity: 1 }], { duration: fadeMs, easing: "ease-out", fill: "backwards" });
      }
      if (action === "remove") {
        // Fondu bouclé aux 3/5 : la ligne a disparu avant que les voisines remontent sur elle.
        return new KeyframeEffect(el, lift
          ? [{ opacity: 1, transform: "translateY(0)" }, { opacity: 0, transform: "translateY(-6px)", offset: 0.6 }, { opacity: 0, transform: "translateY(-6px)" }]
          : [{ opacity: 1 }, { opacity: 0, offset: 0.6 }, { opacity: 0 }], { duration: fadeMs, easing: "ease-out" });
      }
      if (off || m.level !== "full" || !oldC || !newC) return noop();
      const dx = oldC.left - newC.left;
      const dy = oldC.top - newC.top;
      if (dx === 0 && dy === 0) return noop();
      return new KeyframeEffect(el, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }],
        { duration: Math.round(QUEUE_SHIFT_MS * m.scale), easing: "cubic-bezier(.2, 0, 0, 1)" });
    }

    // Ligne de détail (panneau de pistes) : son ouverture / fermeture a sa propre transition de hauteur
    // (FileTable). AutoAnimate remet à la fin un élément retiré dans le DOM pour l'animer : ici il
    // réafficherait le panneau en pleine taille un instant. On le garde donc invisible, et sans effet.
    if (table && (el as HTMLElement).classList?.contains("track-detail-row")) {
      if (action === "remove") {
        return [
          // Sans `fill`, une durée nulle n'applique rien : le panneau (styles de transition déjà retirés)
          // serait peint une image en pleine taille. `collapse` retire la ligne de la mise en page.
          new KeyframeEffect(el, [{ visibility: "collapse", opacity: 0 }, { visibility: "collapse", opacity: 0 }], { duration: 1, fill: "both" }),
          { styleReset: false },
        ] as [KeyframeEffect, { styleReset: false }];
      }
      return noop();
    }

    if (action === "add") {
      if (!animateAdd || off) return noop();
      return fx(slide && !table
        ? [{ opacity: 0, transform: "scale(.98)" }, { opacity: 1, transform: "scale(1)" }]
        : [{ opacity: 0 }, { opacity: 1 }]);
    }

    if (action === "remove") {
      const eff = fx(slide && !table
        ? [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.98)" }]
        : [{ opacity: 1 }, { opacity: 0 }]);
      return table ? ([eff, { styleReset: false }] as [KeyframeEffect, { styleReset: false }]) : eff;
    }

    // remain : glissement vers la nouvelle position (technique FLIP), seulement en mode « slide »
    if (!slide || off || !oldC || !newC) return noop();
    const dx = oldC.left - newC.left;
    const dy = oldC.top - newC.top;
    if (dx === 0 && dy === 0) return noop();
    return fx([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }]);
  }) as AutoAnimationPlugin;
}

export function listAnimate(node: HTMLElement, options: ListAnimateOptions = {}) {
  const ref = { o: options };
  const controller = autoAnimate(node, makePlugin(ref));
  if (options.disabled) controller.disable();
  return {
    update(next: ListAnimateOptions = {}) {
      ref.o = next;
      if (next.disabled) controller.disable(); else controller.enable();
    },
    destroy() { controller.disable(); },
  };
}
