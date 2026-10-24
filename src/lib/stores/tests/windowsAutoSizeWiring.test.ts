// Câblage de la taille des fenêtres (sources lues en texte brut : les .svelte ne se chargent pas sous Vitest).
import { describe, expect, it } from "vitest";

const raw = import.meta.glob<string>(["/src/ui/AppWindow.svelte", "/src/ui/base/SettingRow.svelte", "/src/ui/base/SettingPage.svelte", "/src/ui/base/Modal.svelte"], { query: "?raw", import: "default", eager: true });
const get = (suffix: string) => Object.entries(raw).find(([k]) => k.endsWith(suffix))![1];

describe("AppWindow — taille par CSS (plus de mesure JS)", () => {
  const src = get("ui/AppWindow.svelte");
  it("la hauteur auto vient du CSS : classe win-auto, plafond = écran moins la barre de titre", () => {
    expect(src).toMatch(/win-auto/);
    expect(src).toMatch(/max-height: calc\(100dvh/);
  });
  it("plus de mesure ni de minuteries : pas d'autoSizer, de ResizeObserver ni de win-pending", () => {
    expect(src).not.toMatch(/createAutoSizer|ResizeObserver|MutationObserver|win-pending|win-measuring|SETTLE_MS/);
  });
  it("override : mémorisé à la fin du redimensionnement, bouton de reset présent", () => {
    expect(src).toMatch(/onresized=/);
    expect(src).toMatch(/onresizestart=/);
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
  it("clic en dehors : ferme les fenêtres d'outils (pas Logs ni la Visite guidée), sans toucher aux contrôles", () => {
    expect(src).toMatch(/closeOnOutside=\{!fixed && key !== "tour"\}/);
    const modal = get("base/Modal.svelte");
    expect(modal).toMatch(/addEventListener\("pointerdown"/);
    expect(modal).toMatch(/OUTSIDE_IGNORE/);
    expect(modal).toMatch(/stack\.length > 0/); // jamais par-dessus une vraie modale
  });
  it("Logs garde une hauteur explicite (sa console remplit 100 % du corps)", () => {
    expect(src).toMatch(/fixedHeight/);
  });
});
