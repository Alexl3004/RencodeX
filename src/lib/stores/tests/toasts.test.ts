import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { toasts } from "../app/toasts.svelte";

// toasts.svelte.ts est de la logique d'état pure ($state + setTimeout), sans
// dépendance Tauri ni DOM : testable directement, contrairement à
// updater.svelte.ts qui a besoin de mocks (voir updater.svelte.test.ts).

beforeEach(() => {
  vi.useFakeTimers();
  toasts.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("add (via success/error/warn/info)", () => {
  it("empile un toast avec un id croissant", () => {
    const id1 = toasts.success("ok 1");
    const id2 = toasts.success("ok 2");
    expect(id2).toBeGreaterThan(id1);
    expect(toasts.items).toHaveLength(2);
  });

  it("success/warn/info ont un compteur à 1 et duration>0 par défaut", () => {
    toasts.info("bonjour");
    const t = toasts.items[0];
    expect(t.type).toBe("info");
    expect(t.count).toBe(1);
    expect(t.duration).toBeGreaterThan(0);
  });

  it("error est persistant (duration=0) par défaut, contrairement aux autres types", () => {
    toasts.error("boom");
    toasts.warn("attention");
    toasts.info("info");
    toasts.success("ok");
    const byType = Object.fromEntries(toasts.items.map(t => [t.type, t.duration]));
    expect(byType.error).toBe(0);
    expect(byType.warn).toBeGreaterThan(0);
    expect(byType.info).toBeGreaterThan(0);
    expect(byType.success).toBeGreaterThan(0);
  });

  it("les durées par défaut respectent l'ordre de priorité error > warn > (success/info)", () => {
    toasts.error("e");
    toasts.warn("w");
    toasts.success("s");
    const [e, w, s] = toasts.items.map(t => t.duration);
    // error=0 (persistant) n'entre pas dans la comparaison de durée active
    expect(w).toBeGreaterThan(s);
  });

  it("un duration explicite dans opts prévaut sur le défaut du type", () => {
    const id = toasts.success("perso", { duration: 1234 });
    expect(toasts.items.find(t => t.id === id)!.duration).toBe(1234);
  });

  it("error accepte quand même un duration explicite (override du défaut 0)", () => {
    toasts.error("boom", { duration: 3000 });
    expect(toasts.items[0].duration).toBe(3000);
  });
});

describe("dédoublonnage", () => {
  it("un même (type, message) incrémente count au lieu d'empiler un doublon", () => {
    const id1 = toasts.error("Échec réseau");
    const id2 = toasts.error("Échec réseau");
    expect(id2).toBe(id1);
    expect(toasts.items).toHaveLength(1);
    expect(toasts.items[0].count).toBe(2);
  });

  it("le même message mais un type différent n'est PAS dédupliqué", () => {
    toasts.warn("Échec réseau");
    toasts.error("Échec réseau");
    expect(toasts.items).toHaveLength(2);
  });

  it("un doublon réinitialise addedAt (pour la barre de progression)", () => {
    toasts.info("répété");
    const firstAddedAt = toasts.items[0].addedAt;
    vi.advanceTimersByTime(1000);
    toasts.info("répété");
    expect(toasts.items[0].addedAt).toBeGreaterThan(firstAddedAt);
  });
});

describe("plafond à 5 toasts visibles", () => {
  it("un 6e toast éjecte le plus ancien (FIFO)", () => {
    for (let i = 1; i <= 6; i++) toasts.info(`toast ${i}`);
    expect(toasts.items).toHaveLength(5);
    expect(toasts.items.map(t => t.message)).toEqual([
      "toast 2", "toast 3", "toast 4", "toast 5", "toast 6",
    ]);
  });
});

describe("auto-remove après duration", () => {
  it("un toast à durée finie disparaît après son délai", () => {
    toasts.success("bref", { duration: 500 });
    expect(toasts.items).toHaveLength(1);
    vi.advanceTimersByTime(499);
    expect(toasts.items).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(toasts.items).toHaveLength(0);
  });

  it("un toast persistant (duration=0) ne disparaît jamais tout seul", () => {
    toasts.error("persistant");
    vi.advanceTimersByTime(60_000);
    expect(toasts.items).toHaveLength(1);
  });
});

describe("remove / clear", () => {
  it("remove retire uniquement le toast ciblé", () => {
    const id1 = toasts.info("a");
    toasts.info("b");
    toasts.remove(id1);
    expect(toasts.items.map(t => t.message)).toEqual(["b"]);
  });

  it("remove sur un id inconnu ne fait rien", () => {
    toasts.info("a");
    toasts.remove(99999);
    expect(toasts.items).toHaveLength(1);
  });

  it("clear vide tous les toasts", () => {
    toasts.info("a");
    toasts.error("b");
    toasts.clear();
    expect(toasts.items).toHaveLength(0);
  });
});

describe("action", () => {
  it("conserve le callback action tel quel", () => {
    const onClick = vi.fn();
    toasts.warn("avec action", { action: { label: "Réessayer", onClick } });
    const t = toasts.items[0];
    expect(t.action?.label).toBe("Réessayer");
    t.action?.onClick();
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe("pause / resume", () => {
  it("pause fige le timer, resume le relance avec le temps restant", () => {
    const id = toasts.info("pausable", { duration: 4000 });
    vi.advanceTimersByTime(1000);
    toasts.pause(id);
    vi.advanceTimersByTime(60_000);
    expect(toasts.items).toHaveLength(1);       // toujours là malgré 60 s
    toasts.resume(id);
    vi.advanceTimersByTime(2999);
    expect(toasts.items).toHaveLength(1);       // restait 3000 ms
    vi.advanceTimersByTime(1);
    expect(toasts.items).toHaveLength(0);
  });

  it("pause / resume sont sans effet sur un toast persistant", () => {
    const id = toasts.error("persistant");
    toasts.pause(id);
    toasts.resume(id);
    vi.advanceTimersByTime(60_000);
    expect(toasts.items).toHaveLength(1);
  });
});

describe("dédoublonnage : timer réarmé", () => {
  it("le toast ne disparaît pas à l'échéance d'origine", () => {
    toasts.info("répété", { duration: 1000 });
    vi.advanceTimersByTime(900);
    toasts.info("répété", { duration: 1000 });
    vi.advanceTimersByTime(500);                // 1400 ms depuis le 1er ajout
    expect(toasts.items).toHaveLength(1);
    vi.advanceTimersByTime(500);
    expect(toasts.items).toHaveLength(0);
  });
});

describe("plafond : un toast persistant survit", () => {
  it("éjecte le plus ancien toast temporaire plutôt qu'une erreur persistante", () => {
    toasts.error("à garder");
    for (let i = 1; i <= 5; i++) toasts.info(`t${i}`);
    expect(toasts.items).toHaveLength(5);
    expect(toasts.items.some(t => t.message === "à garder")).toBe(true);
    expect(toasts.items.some(t => t.message === "t1")).toBe(false);
  });
});

describe("réglages poussés par l'UI", () => {
  afterEach(() => { toasts.setMaxVisible(5); toasts.setDurationScale(1); });

  it("setMaxVisible change le plafond", () => {
    toasts.setMaxVisible(3);
    for (let i = 1; i <= 4; i++) toasts.info(`t${i}`);
    expect(toasts.items.map(t => t.message)).toEqual(["t2", "t3", "t4"]);
  });

  it("setDurationScale met à l'échelle les durées finies, pas les persistantes", () => {
    toasts.setDurationScale(2);
    toasts.info("fini", { duration: 1000 });
    toasts.error("persistant");
    expect(toasts.items[0].duration).toBe(2000);
    expect(toasts.items[1].duration).toBe(0);
  });
});

describe("loading / update", () => {
  it("loading est persistant ; update le transforme et réarme sa durée", () => {
    const id = toasts.loading("Extraction…");
    expect(toasts.items[0].duration).toBe(0);
    toasts.update(id, { type: "success", message: "Terminé" });
    expect(toasts.items[0].type).toBe("success");
    expect(toasts.items[0].duration).toBeGreaterThan(0);
    vi.advanceTimersByTime(4000);
    expect(toasts.items).toHaveLength(0);
  });
});
