// Câblage de l'auto-size (sources lues en texte brut : les .svelte ne se chargent pas sous Vitest).
import { describe, expect, it } from "vitest";

const raw = import.meta.glob<string>(["/src/ui/AppWindow.svelte", "/src/ui/base/SettingRow.svelte", "/src/ui/base/SettingPage.svelte"], { query: "?raw", import: "default", eager: true });
const get = (suffix: string) => Object.entries(raw).find(([k]) => k.endsWith(suffix))![1];

describe("AppWindow — câblage auto-size", () => {
  const src = get("ui/AppWindow.svelte");
  it("masque la fenêtre tant qu'elle n'est pas mesurée (win-pending) et la mesure avant paint", () => {
    expect(src).toMatch(/revealed \? "" : "win-pending"/);
    expect(src).toMatch(/visibility: hidden/);
    expect(src).toMatch(/s\.start\(\)/);
  });
  it("n'impose plus de hauteur fixe à la Modal (height auto jusqu'à la mesure)", () => {
    expect(src).not.toMatch(/height=\{meta\.height\}/);
  });
  it("override : mémorisé à la fin du redimensionnement, bouton de reset présent", () => {
    expect(src).toMatch(/onresized=/);
    expect(src).toMatch(/Réinitialiser la taille/);
    expect(src).toMatch(/windowSizes\.clear\(id\)/);
  });
  // Les valeurs compactes (app.css) ne sont pas lisibles sous Vitest (le plugin Tailwind vide le .css brut) : à valider à l'écran.
  it("la densité compacte est limitée à data-surface=\"window\"", () => {
    expect(src).toContain('data-surface="window"');
  });
  it("les composants gardent leurs valeurs d'origine hors fenêtre (repli des variables)", () => {
    expect(get("base/SettingRow.svelte")).toContain("var(--sr-min-h, 48px)");
    expect(get("base/SettingPage.svelte")).toContain("var(--win-gap, 24px)");
  });
});
