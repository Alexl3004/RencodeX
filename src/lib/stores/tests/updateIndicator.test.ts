// Indicateur de mise à jour (sans notification) : câblage vérifié sur les sources (.svelte non chargeables sous Vitest).
import { describe, expect, it } from "vitest";

const raw = import.meta.glob<string>(["/src/ui/UpdateBadge.svelte", "/src/ui/TopBar.svelte", "/src/ui/MenuBar.svelte", "/src/lib/stores/app/updater.svelte.ts"], { query: "?raw", import: "default", eager: true });
const get = (suffix: string) => Object.entries(raw).find(([k]) => k.endsWith(suffix))![1];

describe("indicateur de mise à jour disponible", () => {
  it("la pastille n'existe que si about.status === « available » et ouvre Aide › À propos", () => {
    const c = get("ui/UpdateBadge.svelte");
    expect(c).toMatch(/about\.status === "available"/);
    expect(c).toMatch(/windows\.open\(\{ id: "help-about" \}\)/);
  });
  it("la barre de titre l'affiche à côté de Logs", () => {
    const c = get("ui/TopBar.svelte");
    expect(c).toMatch(/<UpdateBadge \/>/);
    expect(c.indexOf("<UpdateBadge />")).toBeLessThan(c.indexOf("<LogsButton />"));
  });
  it("le menu Aide porte un point, et « À propos » une pastille de version", () => {
    const c = get("ui/MenuBar.svelte");
    expect(c).toMatch(/menubar-dot/);
    expect(c).toMatch(/entry\.windowId === "help-about" && updateAvailable/);
  });
  it("le journal indique le bon chemin (Aide › À propos)", () => {
    expect(get("lib/stores/app/updater.svelte.ts")).toContain("Installation possible depuis Aide › À propos");
  });
});
