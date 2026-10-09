import { describe, it, expect, vi, beforeEach } from "vitest";

// Mocks des trois dépendances Tauri : aucun vrai serveur, aucun vrai relaunch.
const getVersionMock = vi.fn();
const getTauriVersionMock = vi.fn();
vi.mock("@tauri-apps/api/app", () => ({
  getVersion: (...a: unknown[]) => getVersionMock(...a),
  getTauriVersion: (...a: unknown[]) => getTauriVersionMock(...a),
}));

const checkMock = vi.fn();
vi.mock("@tauri-apps/plugin-updater", () => ({
  check: (...a: unknown[]) => checkMock(...a),
}));

const relaunchMock = vi.fn();
vi.mock("@tauri-apps/plugin-process", () => ({
  relaunch: (...a: unknown[]) => relaunchMock(...a),
}));

// Le store est un singleton : on ré-importe un module neuf pour chaque test.
async function freshAbout() {
  vi.resetModules();
  return (await import("../app/about.svelte")).about;
}

beforeEach(() => {
  getVersionMock.mockReset().mockResolvedValue("1.0.8");
  getTauriVersionMock.mockReset().mockResolvedValue("2.1.0");
  checkMock.mockReset();
  relaunchMock.mockReset().mockResolvedValue(undefined);
});

describe("about — version installée", () => {
  it("charge la version de l'app et du runtime Tauri", async () => {
    const about = await freshAbout();
    expect(about.version).toBeNull();
    await about.init();
    expect(about.version).toBe("1.0.8");
    expect(about.tauriVersion).toBe("2.1.0");
  });

  it("ne lève pas si getVersion échoue (version reste null)", async () => {
    getVersionMock.mockRejectedValue(new Error("denied"));
    const about = await freshAbout();
    await expect(about.init()).resolves.toBeUndefined();
    expect(about.version).toBeNull();
    expect(about.tauriVersion).toBe("2.1.0");
  });

  it("init est idempotent : pas de second appel une fois chargé", async () => {
    const about = await freshAbout();
    await about.init();
    await about.init();
    expect(getVersionMock).toHaveBeenCalledOnce();
  });
});

describe("about — vérification", () => {
  it("aucune mise à jour → statut uptodate", async () => {
    checkMock.mockResolvedValue(null);
    const about = await freshAbout();
    await about.checkNow();
    expect(about.status).toBe("uptodate");
    expect(about.latestVersion).toBeNull();
    expect(about.lastCheckedAt).not.toBeNull();
  });

  it("mise à jour trouvée → statut available + métadonnées, sans installer", async () => {
    const downloadAndInstall = vi.fn();
    checkMock.mockResolvedValue({
      version: "1.0.9", body: "Correctifs", date: "2026-09-30T10:00:00Z", downloadAndInstall,
    });
    const about = await freshAbout();
    await about.checkNow();
    expect(about.status).toBe("available");
    expect(about.latestVersion).toBe("1.0.9");
    expect(about.notes).toBe("Correctifs");
    expect(about.publishedAt).toBe("2026-09-30T10:00:00Z");
    expect(downloadAndInstall).not.toHaveBeenCalled();
    expect(relaunchMock).not.toHaveBeenCalled();
  });

  it("check() qui rejette → statut error avec le message", async () => {
    checkMock.mockRejectedValue(new Error("404 latest.json"));
    const about = await freshAbout();
    await about.checkNow();
    expect(about.status).toBe("error");
    expect(about.error).toBe("404 latest.json");
  });

  it("ignore un second clic pendant une vérification en cours", async () => {
    let resolve!: (v: null) => void;
    checkMock.mockReturnValue(new Promise<null>((r) => (resolve = r)));
    const about = await freshAbout();
    const first = about.checkNow();
    await about.checkNow();
    expect(checkMock).toHaveBeenCalledOnce();
    resolve(null);
    await first;
    expect(about.status).toBe("uptodate");
  });

  it("une nouvelle vérification réussie efface l'erreur précédente", async () => {
    checkMock.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(null);
    const about = await freshAbout();
    await about.checkNow();
    await about.checkNow();
    expect(about.error).toBeNull();
    expect(about.status).toBe("uptodate");
  });
});

describe("about — installation", () => {
  it("ne fait rien tant qu'aucune mise à jour n'a été trouvée", async () => {
    const about = await freshAbout();
    await about.install();
    expect(about.status).toBe("idle");
    expect(relaunchMock).not.toHaveBeenCalled();
  });

  it("suit la progression puis relance après le téléchargement", async () => {
    const seen: Array<number | null> = [];
    const downloadAndInstall = vi.fn(async (cb: (e: unknown) => void) => {
      cb({ event: "Started", data: { contentLength: 1000 } });
      cb({ event: "Progress", data: { chunkLength: 250 } });
      seen.push(about.progress);
      cb({ event: "Progress", data: { chunkLength: 750 } });
      seen.push(about.progress);
      cb({ event: "Finished" });
    });
    checkMock.mockResolvedValue({ version: "1.0.9", downloadAndInstall });
    const about = await freshAbout();
    await about.checkNow();
    await about.install();

    expect(seen).toEqual([25, 100]);
    expect(about.status).toBe("installing");
    expect(relaunchMock).toHaveBeenCalledOnce();
    expect(downloadAndInstall.mock.invocationCallOrder[0])
      .toBeLessThan(relaunchMock.mock.invocationCallOrder[0]);
  });

  it("progress vaut null quand la taille totale est inconnue", async () => {
    const downloadAndInstall = vi.fn(async (cb: (e: unknown) => void) => {
      cb({ event: "Started", data: {} });
      cb({ event: "Progress", data: { chunkLength: 500 } });
      seenProgress = about.progress;
    });
    let seenProgress: number | null = -1;
    checkMock.mockResolvedValue({ version: "1.0.9", downloadAndInstall });
    const about = await freshAbout();
    await about.checkNow();
    await about.install();
    expect(seenProgress).toBeNull();
  });

  it("échec du téléchargement → statut error, pas de relaunch", async () => {
    const downloadAndInstall = vi.fn().mockRejectedValue(new Error("disk full"));
    checkMock.mockResolvedValue({ version: "1.0.9", downloadAndInstall });
    const about = await freshAbout();
    await about.checkNow();
    await about.install();
    expect(about.status).toBe("error");
    expect(about.error).toBe("disk full");
    expect(relaunchMock).not.toHaveBeenCalled();
  });
});