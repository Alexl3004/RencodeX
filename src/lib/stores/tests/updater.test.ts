import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mocks Tauri ────────────────────────────────────────────────────────────
// checkForUpdate() ne doit jamais toucher un vrai serveur de mise à jour ni
// relancer réellement le process pendant les tests : on mocke les trois
// dépendances externes (plugin-updater, plugin-process, toasts) et on vérifie
// que updater.svelte.ts les enchaîne dans le bon ordre selon le scénario.

const checkMock = vi.fn();
vi.mock("@tauri-apps/plugin-updater", () => ({
  check: (...args: unknown[]) => checkMock(...args),
}));

const relaunchMock = vi.fn();
vi.mock("@tauri-apps/plugin-process", () => ({
  relaunch: (...args: unknown[]) => relaunchMock(...args),
}));

const toastsMock = {
  success: vi.fn(),
  error:   vi.fn(),
  warn:    vi.fn(),
  info:    vi.fn(),
};
vi.mock("$lib/stores/toasts.svelte", () => ({
  toasts: toastsMock,
}));

const { checkForUpdate } = await import("../updater.svelte");

beforeEach(() => {
  checkMock.mockReset();
  relaunchMock.mockReset();
  toastsMock.success.mockReset();
  toastsMock.error.mockReset();
  toastsMock.warn.mockReset();
  toastsMock.info.mockReset();
});

describe("checkForUpdate — aucune mise à jour disponible", () => {
  it("affiche un toast de succès quand silent=false (défaut)", async () => {
    checkMock.mockResolvedValue(null);
    await checkForUpdate();
    expect(toastsMock.success).toHaveBeenCalledWith("RenCodeX est à jour");
    expect(relaunchMock).not.toHaveBeenCalled();
  });

  it("n'affiche rien quand silent=true (vérif silencieuse au démarrage)", async () => {
    checkMock.mockResolvedValue(null);
    await checkForUpdate(true);
    expect(toastsMock.success).not.toHaveBeenCalled();
    expect(toastsMock.warn).not.toHaveBeenCalled();
    expect(toastsMock.error).not.toHaveBeenCalled();
  });
});

describe("checkForUpdate — mise à jour disponible", () => {
  it("télécharge, installe puis relance, avec les toasts warn→success dans l'ordre", async () => {
    const downloadAndInstall = vi.fn().mockResolvedValue(undefined);
    checkMock.mockResolvedValue({ version: "2.1.0", downloadAndInstall });

    await checkForUpdate();

    expect(toastsMock.warn).toHaveBeenCalledWith(
      "Nouvelle version 2.1.0 disponible — installation..."
    );
    expect(downloadAndInstall).toHaveBeenCalledOnce();
    expect(toastsMock.success).toHaveBeenCalledWith(
      "Mise à jour installée — redémarrage..."
    );
    expect(relaunchMock).toHaveBeenCalledOnce();

    // Ordre exact des appels : downloadAndInstall doit terminer AVANT relaunch.
    const installOrder = downloadAndInstall.mock.invocationCallOrder[0];
    const relaunchOrder = relaunchMock.mock.invocationCallOrder[0];
    expect(installOrder).toBeLessThan(relaunchOrder);
  });

  it("le mode silent=true n'empêche PAS l'installation d'une vraie mise à jour trouvée", () => {
    // `silent` ne coupe que les toasts "pas de mise à jour" / "échec" — pas
    // le comportement d'installation lui-même. On le vérifie explicitement
    // car c'est un piège facile à introduire par erreur (silencer tout le
    // bloc plutôt que juste les branches no-op/erreur).
    const downloadAndInstall = vi.fn().mockResolvedValue(undefined);
    checkMock.mockResolvedValue({ version: "2.1.0", downloadAndInstall });

    return checkForUpdate(true).then(() => {
      expect(downloadAndInstall).toHaveBeenCalledOnce();
      expect(relaunchMock).toHaveBeenCalledOnce();
      // Les toasts warn/success de la branche "update trouvée" restent émis
      // même en silent : seule la branche "à jour" est coupée par silent.
      expect(toastsMock.warn).toHaveBeenCalledOnce();
      expect(toastsMock.success).toHaveBeenCalledOnce();
    });
  });
});

describe("checkForUpdate — erreurs", () => {
  it("check() qui rejette affiche un toast d'erreur avec le message, sauf en silent", async () => {
    checkMock.mockRejectedValue(new Error("network down"));

    await checkForUpdate();
    expect(toastsMock.error).toHaveBeenCalledWith(
      "Échec de la mise à jour : Error: network down"
    );
    expect(relaunchMock).not.toHaveBeenCalled();
  });

  it("check() qui rejette en silent=true ne montre aucun toast (échec silencieux)", async () => {
    checkMock.mockRejectedValue(new Error("network down"));
    await checkForUpdate(true);
    expect(toastsMock.error).not.toHaveBeenCalled();
  });

  it("downloadAndInstall() qui rejette affiche aussi un toast d'erreur, pas de relaunch", async () => {
    const downloadAndInstall = vi.fn().mockRejectedValue(new Error("disk full"));
    checkMock.mockResolvedValue({ version: "2.1.0", downloadAndInstall });

    await checkForUpdate();

    expect(toastsMock.error).toHaveBeenCalledWith(
      "Échec de la mise à jour : Error: disk full"
    );
    expect(relaunchMock).not.toHaveBeenCalled();
  });

  it("ne propage jamais d'exception hors de checkForUpdate (toujours catché)", async () => {
    checkMock.mockRejectedValue(new Error("boom"));
    await expect(checkForUpdate()).resolves.toBeUndefined();
  });
});
