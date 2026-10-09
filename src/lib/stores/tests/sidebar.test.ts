import { describe, it, expect, vi, beforeEach } from "vitest";

function stubStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => { data[k] = v; },
    removeItem: (k: string) => { delete data[k]; },
  });
  return data;
}

async function load() {
  vi.resetModules();
  return await import("../app/sidebar.svelte");
}

describe("sidebar store", () => {
  beforeEach(() => { vi.unstubAllGlobals(); });

  it("est déplié par défaut", async () => {
    stubStorage();
    const { sidebar } = await load();
    expect(sidebar.collapsed).toBe(false);
  });

  it("toggle bascule l'état et le persiste", async () => {
    const data = stubStorage();
    const { sidebar, SIDEBAR_STORAGE_KEY } = await load();
    sidebar.toggle();
    expect(sidebar.collapsed).toBe(true);
    expect(data[SIDEBAR_STORAGE_KEY]).toBe("1");
    sidebar.toggle();
    expect(sidebar.collapsed).toBe(false);
    expect(data[SIDEBAR_STORAGE_KEY]).toBe("0");
  });

  it("relit l'état sauvegardé au démarrage", async () => {
    stubStorage({ "rencodex.sidebar.collapsed": "1" });
    const { sidebar } = await load();
    expect(sidebar.collapsed).toBe(true);
  });

  it("ne plante pas si le stockage est indisponible", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("denied"); },
    });
    const { sidebar } = await load();
    expect(sidebar.collapsed).toBe(false);
    sidebar.toggle();
    expect(sidebar.collapsed).toBe(true);
  });

  it("sidebarCollapsed ignore le réglage en navigation horizontale", async () => {
    stubStorage({ "rencodex.sidebar.collapsed": "1" });
    const { sidebarCollapsed } = await load();
    expect(sidebarCollapsed("vertical")).toBe(true);
    expect(sidebarCollapsed("horizontal")).toBe(false);
  });
});
