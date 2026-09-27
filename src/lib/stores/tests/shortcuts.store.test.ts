import { describe, it, expect } from "vitest";
import { eventKey, bindingEquals, bindingLabel, DEFAULTS } from "../shortcuts.store.svelte";

function keyEvent(overrides: Partial<KeyboardEvent> & { key: string; code?: string }): KeyboardEvent {
  return {
    code: "",
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...overrides,
  } as KeyboardEvent;
}

describe("eventKey", () => {
  it("retourne le chiffre physique pour les touches Digit/Numpad (indépendant du layout)", () => {
    expect(eventKey(keyEvent({ key: "&", code: "Digit1" }))).toBe("1");
    expect(eventKey(keyEvent({ key: "é", code: "Digit2" }))).toBe("2");
    expect(eventKey(keyEvent({ key: "5", code: "Numpad5" }))).toBe("5");
  });

  it("met en minuscule les touches d'un seul caractère", () => {
    expect(eventKey(keyEvent({ key: "A", code: "KeyA" }))).toBe("a");
  });

  it("laisse inchangées les touches spéciales (plusieurs caractères)", () => {
    expect(eventKey(keyEvent({ key: "Enter", code: "Enter" }))).toBe("Enter");
    expect(eventKey(keyEvent({ key: "ArrowUp", code: "ArrowUp" }))).toBe("ArrowUp");
  });

  it("conserve l'espace tel quel", () => {
    expect(eventKey(keyEvent({ key: " ", code: "Space" }))).toBe(" ");
  });
});

describe("bindingEquals", () => {
  it("compare les modificateurs et la touche (normalisée)", () => {
    expect(bindingEquals({ ctrl: true, key: "o" }, { ctrl: true, key: "O" })).toBe(true);
  });

  it("traite les modificateurs absents comme false", () => {
    expect(bindingEquals({ key: "a" }, { ctrl: false, shift: false, alt: false, key: "a" })).toBe(
      true,
    );
  });

  it("détecte une différence de modificateur", () => {
    expect(bindingEquals({ ctrl: true, key: "o" }, { key: "o" })).toBe(false);
    expect(bindingEquals({ shift: true, key: "o" }, { alt: true, key: "o" })).toBe(false);
  });

  it("détecte une différence de touche", () => {
    expect(bindingEquals({ key: "a" }, { key: "b" })).toBe(false);
  });
});

describe("bindingLabel", () => {
  it("ordonne les modificateurs Ctrl, Alt, Shift puis la touche", () => {
    expect(bindingLabel({ ctrl: true, alt: true, shift: true, key: "o" })).toEqual([
      "Ctrl",
      "Alt",
      "⇧",
      "O",
    ]);
  });

  it("met la touche d'un seul caractère en majuscule", () => {
    expect(bindingLabel({ key: "o" })).toEqual(["O"]);
  });

  it("utilise le libellé spécial pour les touches connues", () => {
    expect(bindingLabel({ key: " " })).toEqual(["Espace"]);
    expect(bindingLabel({ key: "Enter" })).toEqual(["↵"]);
    expect(bindingLabel({ key: "ArrowLeft" })).toEqual(["←"]);
  });

  it("laisse une touche spéciale inconnue telle quelle", () => {
    expect(bindingLabel({ key: "F2" })).toEqual(["F2"]);
  });

  it("ne retourne aucun préfixe de modificateur si aucun n'est actif", () => {
    expect(bindingLabel({ ctrl: false, alt: false, shift: false, key: "a" })).toEqual(["A"]);
  });
});

describe("DEFAULTS", () => {
  it("a des ids uniques", () => {
    const ids = DEFAULTS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("n'a pas de raccourci en double (même binding)", () => {
    for (let i = 0; i < DEFAULTS.length; i++) {
      for (let j = i + 1; j < DEFAULTS.length; j++) {
        expect(bindingEquals(DEFAULTS[i].binding, DEFAULTS[j].binding)).toBe(false);
      }
    }
  });
});