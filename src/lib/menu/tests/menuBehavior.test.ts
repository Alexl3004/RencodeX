// Menus : placement (bascule / borne), saisie de lettres, ouverture de sous-menu au survol avec délai.
import { describe, expect, it } from "vitest";
import {
  MENU_GAP, MENU_MARGIN, SUB_HOVER_DELAY, createHoverIntent, createTypeahead, placeFly, placeMenu, typeaheadIndex,
  type Scheduler,
} from "../menuBehavior";

const VP_SMALL = { w: 960, h: 600 };
const VP_LARGE = { w: 1366, h: 768 };

describe("placeMenu — bascule puis borne, jamais hors fenêtre", () => {
  const size = { w: 232, h: 300 };

  it("assez de place : le menu s'ouvre sur le point", () => {
    expect(placeMenu(size, VP_LARGE, { x: 100, y: 100 })).toEqual({ left: 100, top: 100 });
  });

  it("flip horizontal : pas de place à droite → le menu s'ouvre vers la gauche du clic", () => {
    const r = placeMenu(size, VP_SMALL, { x: 900, y: 100 });
    expect(r.left).toBe(900 - 232);
  });

  it("flip vertical : pas de place en dessous → le bas du menu touche le clic", () => {
    const r = placeMenu(size, VP_SMALL, { x: 100, y: 500 });
    expect(r.top).toBe(500 - 300);
  });

  it("ni à gauche ni au-dessus : clamp dans la fenêtre", () => {
    const tall = { w: 232, h: 580 };
    const r = placeMenu(tall, VP_SMALL, { x: 100, y: 300 });
    expect(r.top).toBe(VP_SMALL.h - 580 - MENU_MARGIN);
    const wide = { w: 958, h: 100 };
    expect(placeMenu(wide, VP_SMALL, { x: 500, y: 10 }).left).toBe(MENU_MARGIN);
  });

  it("anchor « element » (barre de menus) : seulement borné, jamais basculé", () => {
    const r = placeMenu(size, VP_SMALL, { x: 900, y: 500, anchor: "element" });
    expect(r.left).toBe(VP_SMALL.w - 232 - MENU_MARGIN);
    expect(r.top).toBe(VP_SMALL.h - 300 - MENU_MARGIN);
  });

  it("alignEnd : x = bord droit du menu, borné sans bascule", () => {
    expect(placeMenu(size, VP_LARGE, { x: 500, y: 40, alignEnd: true }).left).toBe(500 - 232);
    expect(placeMenu(size, VP_LARGE, { x: 100, y: 40, alignEnd: true }).left).toBe(MENU_MARGIN);
  });

  it("balayage 960×600 et 1366×768 : le menu reste entièrement visible quel que soit le point", () => {
    for (const vp of [VP_SMALL, VP_LARGE]) {
      for (const s of [{ w: 232, h: 120 }, { w: 280, h: 420 }, { w: 232, h: 560 }]) {
        for (let x = 0; x <= vp.w; x += 60) {
          for (let y = 0; y <= vp.h; y += 50) {
            for (const anchor of ["cursor", "element"] as const) {
              const r = placeMenu(s, vp, { x, y, anchor });
              // Bascule : le bord du menu peut toucher le point de clic (donc la fenêtre) ; sinon marge de 6 px.
              expect(r.left).toBeGreaterThanOrEqual(MENU_MARGIN);
              expect(r.top).toBeGreaterThanOrEqual(MENU_MARGIN);
              expect(r.left + s.w).toBeLessThanOrEqual(vp.w);
              expect(r.top + s.h).toBeLessThanOrEqual(vp.h);
            }
          }
        }
      }
    }
  });
});

describe("placeFly — sous-menu latéral", () => {
  const fly = { w: 200, h: 160 };

  it("à droite du parent, 4 px d'écart, 1re entrée alignée sur le déclencheur", () => {
    const r = placeFly(fly, VP_LARGE, { parent: { left: 100, right: 332 }, trigger: { top: 80 } });
    expect(r.left).toBe(332 + MENU_GAP);
    expect(MENU_GAP).toBe(4);
    expect(r.top).toBe(80 - 5);
  });

  it("flip à gauche quand la place manque à droite", () => {
    const r = placeFly(fly, VP_SMALL, { parent: { left: 700, right: 932 }, trigger: { top: 80 } });
    expect(r.left).toBe(700 - MENU_GAP - 200);
  });

  it("fenêtre trop étroite des deux côtés : recouvre, reste visible", () => {
    const r = placeFly({ w: 300, h: 100 }, { w: 400, h: 600 }, { parent: { left: 50, right: 282 }, trigger: { top: 80 } });
    expect(r.left).toBeGreaterThanOrEqual(MENU_MARGIN);
    expect(r.left + 300).toBeLessThanOrEqual(400 - MENU_MARGIN);
  });

  it("clamp vertical : le bas du sous-menu ne dépasse pas la fenêtre", () => {
    const r = placeFly(fly, VP_SMALL, { parent: { left: 100, right: 332 }, trigger: { top: 560 } });
    expect(r.top + 160).toBeLessThanOrEqual(VP_SMALL.h - MENU_MARGIN);
  });
});

describe("saisie de lettres", () => {
  const labels = ["Presets", "Attribution automatique", "Règles audio", "Vérification des encodages"];

  it("saute à la première entrée qui commence par la lettre, accents et casse ignorés", () => {
    expect(typeaheadIndex(labels, -1, "r")).toBe(2);
    expect(typeaheadIndex(labels, -1, "V")).toBe(3);
    expect(typeaheadIndex(labels, -1, "é")).toBe(-1);
  });

  it("une même lettre répétée parcourt les entrées qui commencent par elle", () => {
    const l = ["Aperçu", "Apparence", "Annuler"];
    expect(typeaheadIndex(l, -1, "a")).toBe(0);
    expect(typeaheadIndex(l, 0, "a")).toBe(1);
    expect(typeaheadIndex(l, 2, "a")).toBe(0); // boucle
  });

  it("plusieurs lettres : la saisie s'affine à partir de l'entrée courante", () => {
    const l = ["Apparence", "Aperçu", "Annuler"];
    expect(typeaheadIndex(l, 0, "ap")).toBe(0);
    expect(typeaheadIndex(l, 0, "ape")).toBe(1);
    expect(typeaheadIndex(l, 0, "x")).toBe(-1);
  });

  it("le tampon repart de zéro après un silence, l'Espace n'est une lettre que pendant une saisie", () => {
    let t = 0;
    const ta = createTypeahead(() => t);
    expect(ta.active()).toBe(false);
    expect(ta.push("a")).toBe("a");
    t = 200;
    expect(ta.active()).toBe(true);
    expect(ta.push("p")).toBe("ap");
    t = 2000;
    expect(ta.active()).toBe(false);
    expect(ta.push("r")).toBe("r");
  });
});

function fakeScheduler() {
  let now = 0;
  let id = 0;
  const tasks = new Map<number, { at: number; fn: () => void }>();
  const sched: Scheduler = {
    set: (fn, ms) => {
      tasks.set(++id, { at: now + ms, fn });
      return id;
    },
    clear: (i) => void tasks.delete(i as number),
  };
  return {
    sched,
    advance(ms: number) {
      now += ms;
      for (const [k, t] of [...tasks]) if (t.at <= now) { tasks.delete(k); t.fn(); }
    },
    count: () => tasks.size,
  };
}

describe("ouverture de sous-menu au survol (200 ms)", () => {
  function setup() {
    const clock = fakeScheduler();
    let sub: string | null = null;
    const intent = createHoverIntent<string | null>((t) => (sub = t), () => sub, SUB_HOVER_DELAY, clock.sched);
    return { clock, intent, get sub() { return sub; } };
  }

  it("le délai par défaut est de 200 ms", () => {
    expect(SUB_HOVER_DELAY).toBe(200);
  });

  it("n'ouvre pas avant 200 ms, ouvre à 200 ms", () => {
    const s = setup();
    s.intent.hover("presets");
    s.clock.advance(199);
    expect(s.sub).toBe(null);
    s.clock.advance(1);
    expect(s.sub).toBe("presets");
  });

  it("passage rapide sur une entrée : aucune ouverture (annulée par l'entrée suivante)", () => {
    const s = setup();
    s.intent.hover("presets");
    s.clock.advance(100);
    s.intent.hover(null); // autre entrée, sans sous-menu
    s.clock.advance(500);
    expect(s.sub).toBe(null);
  });

  it("un seul sous-menu à la fois : survoler une autre entrée à sous-menu remplace le précédent", () => {
    const s = setup();
    s.intent.hover("presets");
    s.clock.advance(200);
    expect(s.sub).toBe("presets");
    s.intent.hover("auto-assign");
    s.clock.advance(199);
    expect(s.sub).toBe("presets");
    s.clock.advance(1);
    expect(s.sub).toBe("auto-assign");
  });

  it("survol d'une entrée sans sous-menu : le sous-menu ouvert se ferme après le délai", () => {
    const s = setup();
    s.intent.hover("presets");
    s.clock.advance(200);
    s.intent.hover(null);
    s.clock.advance(199);
    expect(s.sub).toBe("presets");
    s.clock.advance(1);
    expect(s.sub).toBe(null);
  });

  it("le pointeur qui revient sur l'entrée déjà ouverte annule la fermeture planifiée", () => {
    const s = setup();
    s.intent.hover("presets");
    s.clock.advance(200);
    s.intent.hover(null);
    s.clock.advance(100);
    s.intent.hover("presets");
    s.clock.advance(1000);
    expect(s.sub).toBe("presets");
    expect(s.clock.count()).toBe(0);
  });

  it("re-survoler la même entrée ne repousse pas l'échéance", () => {
    const s = setup();
    s.intent.hover("presets");
    s.clock.advance(150);
    s.intent.hover("presets");
    s.clock.advance(50);
    expect(s.sub).toBe("presets");
  });

  it("le clic ouvre immédiatement et annule l'échéance en cours", () => {
    const s = setup();
    s.intent.hover("auto-assign");
    s.intent.immediate("presets");
    expect(s.sub).toBe("presets");
    s.clock.advance(1000);
    expect(s.sub).toBe("presets");
  });
});
