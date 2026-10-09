import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mocks ──────────────────────────────────────────────────────────────────
// checkForUpdateAtStartup() ne doit jamais installer de mise à jour toute seule :
// il vérifie via le store `about`, puis propose un toast avec un bouton.

const aboutMock = {
  status: "idle" as string,
  latestVersion: null as string | null,
  checkNow: vi.fn(),
  install: vi.fn(),
};
vi.mock("$lib/stores/app/about.svelte", () => ({ about: aboutMock }));

const encoderMock = { encoding: false };
vi.mock("$lib/stores/encoder.svelte", () => ({ encoder: encoderMock }));

const toastsMock = {
  success: vi.fn(),
  error:   vi.fn(),
  warn:    vi.fn(),
  info:    vi.fn(),
};
vi.mock("$lib/stores/app/toasts.svelte", () => ({ toasts: toastsMock }));

const { checkForUpdateAtStartup } = await import("../app/updater.svelte");

beforeEach(() => {
  aboutMock.status = "idle";
  aboutMock.latestVersion = null;
  aboutMock.checkNow.mockReset().mockResolvedValue(undefined);
  aboutMock.install.mockReset();
  encoderMock.encoding = false;
  Object.values(toastsMock).forEach((m) => m.mockReset());
});

describe("checkForUpdateAtStartup — rien à proposer", () => {
  it("reste silencieux quand l'app est à jour", async () => {
    aboutMock.status = "uptodate";
    await checkForUpdateAtStartup();
    expect(aboutMock.checkNow).toHaveBeenCalledOnce();
    expect(toastsMock.info).not.toHaveBeenCalled();
    expect(aboutMock.install).not.toHaveBeenCalled();
  });

  it("reste silencieux en cas d'échec (ex. hors-ligne)", async () => {
    aboutMock.status = "error";
    await checkForUpdateAtStartup();
    expect(toastsMock.info).not.toHaveBeenCalled();
    expect(toastsMock.error).not.toHaveBeenCalled();
    expect(aboutMock.install).not.toHaveBeenCalled();
  });
});

describe("checkForUpdateAtStartup — mise à jour disponible", () => {
  beforeEach(() => {
    aboutMock.status = "available";
    aboutMock.latestVersion = "2.1.0";
  });

  it("propose la mise à jour via un toast persistant SANS l'installer", async () => {
    await checkForUpdateAtStartup();

    expect(aboutMock.install).not.toHaveBeenCalled();
    expect(toastsMock.info).toHaveBeenCalledOnce();
    const [message, opts] = toastsMock.info.mock.calls[0];
    expect(message).toContain("2.1.0");
    expect(opts.duration).toBe(0);
    expect(opts.action.label).toMatch(/Installer/);
  });

  it("le bouton « Installer » lance l'installation", async () => {
    await checkForUpdateAtStartup();
    toastsMock.info.mock.calls[0][1].action.onClick();
    expect(aboutMock.install).toHaveBeenCalledOnce();
  });

  it("le bouton refuse d'installer pendant un encodage", async () => {
    encoderMock.encoding = true;
    await checkForUpdateAtStartup();
    toastsMock.info.mock.calls[0][1].action.onClick();
    expect(aboutMock.install).not.toHaveBeenCalled();
    expect(toastsMock.warn).toHaveBeenCalledOnce();
  });
});
