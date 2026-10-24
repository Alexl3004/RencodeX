import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOUR_STEPS, TOUR_STEP_COUNT, tourSelector } from "../app/tourModel";
import { MENUS } from "../app/windowsModel";
import { windows } from "../app/windows.svelte";
import { tour } from "../app/tour.svelte";

// Sources Svelte / TS lues en texte brut : « data-tour réellement posé » sans DOM.
const raw = import.meta.glob<string>(
  ["/src/ui/**/*.svelte", "/src/routes/+page.svelte", "/src/lib/stores/app/tour*.ts", "/src/lib/stores/app/tour.svelte.ts"],
  { query: "?raw", import: "default", eager: true },
);
const src = (suffix: string): string => {
  const k = Object.keys(raw).find((x) => x.endsWith(suffix));
  expect(k, `${suffix} introuvable`).toBeDefined();
  return raw[k!];
};
const noComments = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** Cibles posées : attributs littéraux `data-tour="x"` + `dataTour` des menus (MenuBar pose `data-tour={m.dataTour}`). */
function placedTargets(): Set<string> {
  const out = new Set<string>();
  for (const [path, text] of Object.entries(raw)) {
    if (!path.endsWith(".svelte")) continue;
    for (const m of noComments(text).matchAll(/data-tour="([^"]+)"/g)) out.add(m[1]);
  }
  expect(noComments(src("/ui/MenuBar.svelte"))).toContain("data-tour={m.dataTour}");
  for (const m of MENUS) if (m.dataTour) out.add(m.dataTour);
  return out;
}

describe("tourModel — étapes", () => {
  it("menu-encoding, menu-renaming, menu-stats, logs, menu-settings, menu-help, dans cet ordre, après la barre d'outils", () => {
    expect(TOUR_STEPS.map((s) => s.target)).toEqual([
      "add-files", "output-dir", "encode",
      "menu-encoding", "menu-renaming", "menu-stats", "logs", "menu-settings", "menu-help",
    ]);
    expect(TOUR_STEP_COUNT).toBe(9);
  });

  it("identifiants d'étape uniques, textes non vides, sélecteur data-tour", () => {
    expect(new Set(TOUR_STEPS.map((s) => s.id)).size).toBe(TOUR_STEPS.length);
    for (const s of TOUR_STEPS) {
      expect(s.title.trim(), s.id).not.toBe("");
      expect(s.text.trim(), s.id).not.toBe("");
      expect(tourSelector(s)).toBe(`[data-tour="${s.target}"]`);
    }
  });

  it("aucune étape ne référence un id supprimé (tab-*, ancien « settings »)", () => {
    for (const s of TOUR_STEPS) {
      expect(s.target, s.id).not.toMatch(/^tab-/);
      expect(s.id, s.id).not.toMatch(/^tab-/);
      expect(s.target).not.toBe("settings");
    }
  });
});

describe("tourModel — intégrité des cibles (data-tour réellement posé)", () => {
  it("chaque cible d'étape est posée dans l'interface", () => {
    const placed = placedTargets();
    for (const s of TOUR_STEPS) expect(placed.has(s.target), `data-tour="${s.target}" non posé`).toBe(true);
  });

  it("aucun data-tour orphelin : chaque attribut posé est visé par une étape", () => {
    const targets = new Set(TOUR_STEPS.map((s) => s.target));
    for (const p of placedTargets()) expect(targets.has(p), `data-tour="${p}" sans étape`).toBe(true);
  });

  it("les étapes de menu visent le bouton du menu fermé : une valeur par menu, posée par MenuBar", () => {
    expect(MENUS.map((m) => m.dataTour)).toEqual(["menu-encoding", "menu-renaming", "menu-stats", "menu-settings", "menu-help"]);
    expect(noComments(src("/ui/LogsButton.svelte"))).toContain('data-tour="logs"');
  });
});

describe("visite guidée — plus de navigation par onglets", () => {
  it("aucune référence à activeTab, goHome ou aux anciens onglets dans le tour", () => {
    for (const f of ["/ui/TourOverlay.svelte", "/lib/stores/app/tour.svelte.ts", "/lib/stores/app/tourModel.ts"]) {
      const t = noComments(src(f));
      expect(t, f).not.toMatch(/activeTab/);
      expect(t, f).not.toMatch(/goHome/);
      expect(t, f).not.toMatch(/tab-(encoding|renaming|stats|logs)/);
    }
  });

  it("+page.svelte branche le tour sur closeAllWindows (plus de goHome)", () => {
    const page = noComments(src("/routes/+page.svelte"));
    expect(page).toContain("closeAllWindows={() => windows.closeAllWindows()}");
    expect(page).not.toMatch(/goHome/);
    expect(noComments(src("/ui/TourOverlay.svelte"))).toMatch(/closeAllWindows/);
  });
});

describe("closeAllWindows / démarrage de la visite", () => {
  beforeEach(() => {
    windows.unregisterGuard("settings-discord");
    windows.close();
    tour.close();
  });

  it("ferme la fenêtre ouverte, sans garde", async () => {
    windows.open({ id: "renaming-template" });
    expect(await windows.closeAllWindows()).toBe(true);
    expect(windows.anyOpen).toBe(false);
  });

  it("aucune fenêtre ouverte : true, rien à faire", async () => {
    expect(await windows.closeAllWindows()).toBe(true);
  });

  it("passe par la garde : refus → la fenêtre reste ouverte", async () => {
    windows.open({ id: "settings-discord" });
    const guard = vi.fn(async () => false);
    windows.registerGuard("settings-discord", guard);
    expect(await windows.closeAllWindows()).toBe(false);
    expect(guard).toHaveBeenCalledOnce();
    expect(windows.isOpen("settings-discord")).toBe(true);
  });

  it("tour.cancel masque la visite sans la marquer comme vue", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    tour.start();
    expect(tour.visible).toBe(true);
    tour.cancel();
    expect(tour.visible).toBe(false);
    expect(store.size).toBe(0);
    tour.start();
    tour.close();
    expect(store.size).toBe(1);
    vi.unstubAllGlobals();
  });
});
