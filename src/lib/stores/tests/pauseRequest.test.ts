import { describe, expect, it, vi } from "vitest";
import { requestPause } from "../encoding/pauseRequest";

const noWait = () => Promise.resolve();

describe("requestPause", () => {
  it("met en pause du premier coup quand un fichier s'encode", async () => {
    const tryPause = vi.fn(async () => true);
    expect(await requestPause(tryPause, () => true, noWait)).toBe("paused");
    expect(tryPause).toHaveBeenCalledTimes(1);
  });

  it("retient la demande faite entre deux fichiers jusqu'au démarrage du suivant", async () => {
    let calls = 0;
    expect(await requestPause(async () => ++calls === 4, () => true, noWait)).toBe("paused");
    expect(calls).toBe(4);
  });

  it("abandonne quand le lot se termine ou est annulé avant", async () => {
    let calls = 0;
    expect(await requestPause(async () => { calls++; return false; }, () => calls < 3, noWait)).toBe("dropped");
    expect(calls).toBe(3);
  });

  it("n'annonce pas de pause si le lot s'est terminé pendant l'essai", async () => {
    let running = true;
    expect(await requestPause(async () => { running = false; return true; }, () => running, noWait)).toBe("dropped");
  });
});
