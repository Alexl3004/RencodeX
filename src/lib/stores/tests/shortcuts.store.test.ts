import { describe, it, expect } from "vitest";
import {
  eventKey, bindingEquals, bindingLabel, DEFAULTS,
  bindingText, shortcutLabel, withShortcut, shortcutsStore,
  type ShortcutId,
} from "../prefs/shortcuts.store.svelte";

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

describe("toggle-sidebar", () => {
  it("existe par défaut (Ctrl+B) dans le groupe Interface et apparaît dans l'infobulle", () => {
    const d = DEFAULTS.find((x) => x.id === "toggle-sidebar")!;
    expect(d.binding).toEqual({ ctrl: true, key: "b" });
    expect(d.group).toBe("Interface");
    expect(withShortcut("Réduire le menu", "toggle-sidebar")).toBe("Réduire le menu (Ctrl+B)");
  });
});

describe("cycle-preset", () => {
  it("existe par défaut (Ctrl+P) et apparaît dans l'infobulle", () => {
    const d = DEFAULTS.find((x) => x.id === "cycle-preset")!;
    expect(d.binding).toEqual({ ctrl: true, key: "p" });
    expect(withShortcut("Changer de préréglage", "cycle-preset")).toBe("Changer de préréglage (Ctrl+P)");
  });
});

describe("bindingText (libellés d'infobulle)", () => {
  it("formate les modificateurs dans l'ordre Ctrl, Alt, Maj", () => {
    expect(bindingText({ ctrl: true, key: "o" })).toBe("Ctrl+O");
    expect(bindingText({ ctrl: true, shift: true, key: "o" })).toBe("Ctrl+Maj+O");
    expect(bindingText({ ctrl: true, alt: true, shift: true, key: "x" })).toBe("Ctrl+Alt+Maj+X");
  });

  it("traduit les touches spéciales en français", () => {
    expect(bindingText({ key: "Delete" })).toBe("Suppr");
    expect(bindingText({ key: " " })).toBe("Espace");
    expect(bindingText({ ctrl: true, key: "Enter" })).toBe("Ctrl+Entrée");
    expect(bindingText({ key: "F2" })).toBe("F2");
    expect(bindingText({ ctrl: true, key: ":" })).toBe("Ctrl+:");
  });
});

describe("shortcutLabel / withShortcut (raccourcis configurables)", () => {
  const id: ShortcutId = "add-files";

  it("renvoie le raccourci par défaut", () => {
    shortcutsStore.reset();
    expect(shortcutLabel(id)).toBe("Ctrl+O");
    expect(withShortcut("Ajouter des fichiers", id)).toBe("Ajouter des fichiers (Ctrl+O)");
  });

  it("suit un raccourci personnalisé, puis sa réinitialisation", () => {
    shortcutsStore.set(id, { ctrl: true, alt: true, key: "P" });
    expect(shortcutLabel(id)).toBe("Ctrl+Alt+P");
    expect(withShortcut("Ajouter des fichiers", id)).toBe("Ajouter des fichiers (Ctrl+Alt+P)");

    shortcutsStore.reset(id);
    expect(shortcutLabel(id)).toBe("Ctrl+O");
  });

  it("combine plusieurs raccourcis sans doublon", () => {
    shortcutsStore.reset();
    expect(withShortcut("Logs", "goto-tab-5", "goto-logs")).toBe("Logs (Ctrl+5 / Ctrl+L)");
    shortcutsStore.set("goto-logs", { ctrl: true, key: "5" });
    expect(withShortcut("Logs", "goto-tab-5", "goto-logs")).toBe("Logs (Ctrl+5)");
    shortcutsStore.reset();
  });

  it("laisse le libellé intact si l'action est inconnue", () => {
    expect(shortcutLabel("nope" as ShortcutId)).toBeNull();
    expect(withShortcut("Texte", "nope" as ShortcutId)).toBe("Texte");
  });
});

describe("raccourcis du fichier focalisé et de la session", () => {
  const byId = (id: string) => DEFAULTS.find((d) => d.id === id)!;

  it("reprend les anciennes touches fixes I / A / R / M et ajoute F pour la commande FFmpeg", () => {
    expect(byId("file-info").binding).toEqual({ key: "i" });
    expect(byId("file-thumbnail").binding).toEqual({ key: "a" });
    expect(byId("file-rename").binding).toEqual({ key: "r" });
    expect(byId("file-menu").binding).toEqual({ key: "m" });
    expect(byId("file-ffmpeg").binding).toEqual({ key: "f" });
  });

  it("actions d'état du fichier : Entrée, Maj+R (R = Renommer) et O, affichées et reconfigurables", () => {
    expect(byId("file-encode").binding).toEqual({ key: "Enter" });
    expect(byId("file-retry").binding).toEqual({ shift: true, key: "r" });
    expect(byId("file-open-output").binding).toEqual({ key: "o" });
    shortcutsStore.reset();
    expect(shortcutLabel("file-encode")).toBe("Entrée");
    expect(shortcutLabel("file-retry")).toBe("Maj+R");
    expect(withShortcut("Réessayer", "file-retry")).toBe("Réessayer (Maj+R)");
    // Reconfigurable comme les autres : le libellé suit.
    shortcutsStore.set("file-retry", { key: "t" });
    expect(shortcutLabel("file-retry")).toBe("T");
    expect(shortcutsStore.conflict({ key: "t" }, "file-open-output")?.id).toBe("file-retry");
    shortcutsStore.reset();
  });

  it("définit un raccourci pour vider la session (Ctrl+Maj+Suppr)", () => {
    expect(byId("clear-session").binding).toEqual({ ctrl: true, shift: true, key: "Delete" });
    shortcutsStore.reset();
    expect(shortcutLabel("clear-session")).toBe("Ctrl+Maj+Suppr");
    expect(withShortcut("Vider la session", "clear-session")).toBe("Vider la session (Ctrl+Maj+Suppr)");
  });

  it("les libellés suivent une personnalisation (ex. Infos : I → Alt+Entrée)", () => {
    shortcutsStore.reset();
    expect(shortcutLabel("file-info")).toBe("I");
    shortcutsStore.set("file-info", { alt: true, key: "Enter" });
    expect(shortcutLabel("file-info")).toBe("Alt+Entrée");
    shortcutsStore.reset("file-info");
    expect(shortcutLabel("file-info")).toBe("I");
  });
});