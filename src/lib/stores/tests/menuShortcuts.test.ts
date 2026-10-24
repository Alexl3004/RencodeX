// Indices de raccourci dans les menus + raccourcis des entrées du menu Encodage.
import { describe, expect, it } from "vitest";
import { DEFAULTS, bindingEquals } from "../prefs/shortcuts.store.svelte";
import { WINDOW_SHORTCUT_TARGETS, shortcutForWindow } from "../prefs/shortcutsModel";

const raw = import.meta.glob<string>(["/src/ui/MenuBar.svelte", "/src/ui/ShortcutManager.svelte"], { query: "?raw", import: "default", eager: true });
const src = (n: string) => raw[Object.keys(raw).find((k) => k.endsWith(n))!];

describe("raccourcis du menu Encodage", () => {
  const find = (id: string) => DEFAULTS.find((d) => d.id === id)!;

  it("défauts : Ctrl+N (créer), Ctrl+Maj+T / U / V (attribution, règles audio, vérification)", () => {
    expect(find("create-preset").binding).toEqual({ ctrl: true, key: "n" });
    expect(find("open-auto-assign").binding).toEqual({ ctrl: true, shift: true, key: "t" });
    expect(find("open-audio-rules").binding).toEqual({ ctrl: true, shift: true, key: "u" });
    expect(find("open-verify").binding).toEqual({ ctrl: true, shift: true, key: "v" });
  });

  it("aucun raccourci par défaut en double", () => {
    for (const a of DEFAULTS) for (const b of DEFAULTS) if (a.id < b.id && a.group === b.group) expect(bindingEquals(a.binding, b.binding), `${a.id} / ${b.id}`).toBe(false);
    for (const a of DEFAULTS) for (const b of DEFAULTS) if (a.id < b.id && ["Navigation", "Encodage", "Fichiers", "Interface"].includes(a.group) && ["Navigation", "Encodage", "Fichiers", "Interface"].includes(b.group))
      expect(bindingEquals(a.binding, b.binding), `${a.id} / ${b.id}`).toBe(false);
  });

  it("fenêtres ouvertes par raccourci : attribution, règles audio, vérification", () => {
    expect(WINDOW_SHORTCUT_TARGETS["open-auto-assign"]).toEqual({ id: "encoding-auto-assign" });
    expect(shortcutForWindow("encoding-audio")).toBe("open-audio-rules");
    expect(shortcutForWindow("encoding-verify")).toBe("open-verify");
    expect(shortcutForWindow("encoding-presets")).toBe("open-encoding");
    expect(shortcutForWindow("renaming-preview")).toBeNull();
  });

  it("câblage : MenuBar affiche l'indice, ShortcutManager exécute les 4 actions", () => {
    const bar = src("/ui/MenuBar.svelte");
    expect(bar).toContain("hint={hintOf(entry.windowId)}");
    expect(bar).toContain('shortcutLabel("create-preset")');
    expect(bar).toContain('shortcutLabel("open-auto-assign")');
    const mgr = src("/ui/ShortcutManager.svelte");
    for (const id of ["create-preset", "open-auto-assign", "open-audio-rules", "open-verify"]) expect(mgr).toContain(`"${id}":`);
  });
});
