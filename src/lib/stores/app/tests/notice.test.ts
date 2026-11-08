import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notice, NOTICE_ACTION_MS, NOTICE_MS } from "../notice.svelte";

describe("notice", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { notice.dismiss(); vi.useRealTimers(); });

  it("s'efface seul après 4 s", () => {
    notice.show("Chemin copié");
    expect(notice.current?.text).toBe("Chemin copié");
    vi.advanceTimersByTime(NOTICE_MS - 1);
    expect(notice.current).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(notice.current).toBeNull();
  });
  it("reste plus longtemps quand une action est proposée", () => {
    notice.show("2 fichiers retirés", { action: { label: "Annuler", run: () => {} } });
    vi.advanceTimersByTime(NOTICE_MS + 1);
    expect(notice.current).not.toBeNull();
    vi.advanceTimersByTime(NOTICE_ACTION_MS);
    expect(notice.current).toBeNull();
  });
  it("un nouveau message remplace l'ancien et repart d'un minuteur neuf", () => {
    notice.show("A");
    vi.advanceTimersByTime(3000);
    notice.show("B");
    vi.advanceTimersByTime(3000);
    expect(notice.current?.text).toBe("B");
    vi.advanceTimersByTime(1000);
    expect(notice.current).toBeNull();
  });
  it("runAction lance l'action puis ferme", () => {
    const run = vi.fn();
    notice.show("Retiré", { action: { label: "Annuler", run } });
    notice.runAction();
    expect(run).toHaveBeenCalledOnce();
    expect(notice.current).toBeNull();
  });
});
