import { describe, expect, it, vi } from "vitest";
import { CalendarSync, type CalendarSource } from "../calendarSync.svelte";
import type { Release } from "../releasesModel";

const anime: Release = { id: "anime:1", source: "anime", day: "2026-12-29", title: "Anime", detail: "Épisode 1", platforms: ["ADN"], pop: 1 };

function setup(animeAt = 100) {
  const m = new Map<string, string>();
  const storage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  const source = { animeAt, anime: [anime], refresh: vi.fn(async () => {}) } satisfies CalendarSource;
  const send = vi.fn(async (_anime: readonly Release[]) => {});
  const log = vi.fn();
  const create = () => new CalendarSync(source, send, storage, log);
  return { source, send, log, create, sync: create() };
}

describe("envoi des animes au Worker", () => {
  it("envoie chaque lecture une seule fois, même après un redémarrage", async () => {
    const { source, send, sync, create } = setup();
    await sync.run();
    await sync.run();
    await create().run();
    expect(send.mock.calls).toEqual([[[anime]]]);
    source.animeAt = 200;
    await sync.run();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("n'envoie rien tant qu'aucun anime n'a été lu", async () => {
    const { send, sync } = setup(0);
    await sync.run();
    expect(send).not.toHaveBeenCalled();
  });

  it("retente un envoi raté, en ne le signalant qu'une fois", async () => {
    const { send, log, sync, create } = setup();
    send.mockRejectedValue(new Error("hors ligne"));
    await sync.run();
    await sync.run();
    expect([send.mock.calls.length, log.mock.calls.map((c) => c[1])]).toEqual([2, ["warn"]]);
    send.mockResolvedValue(undefined);
    await sync.run();
    expect(log.mock.calls.map((c) => c[1])).toEqual(["warn", "success"]);
    await create().run();
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("n'envoie pas deux fois en même temps", async () => {
    const { send, sync } = setup();
    await Promise.all([sync.run(), sync.run()]);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
