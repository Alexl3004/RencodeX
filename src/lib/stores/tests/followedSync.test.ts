import { describe, expect, it, vi } from "vitest";
import { FollowedSync } from "../app/calendarSync.svelte";

function setup(ids: string[]) {
  const data = new Map<string, string>();
  const state = { ids };
  const send = vi.fn(async (_ids: string[]) => {});
  const log = vi.fn();
  const sync = new FollowedSync(() => state.ids, send, { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }, log);
  return { state, send, log, sync };
}

describe("envoi de Ma liste au bot", () => {
  it("n'envoie que les changements, retrait du dernier titre compris", async () => {
    const { state, send, sync } = setup([]);
    await sync.run();
    expect(send).not.toHaveBeenCalled();
    state.ids = ["anime:1", "movies:2"];
    await sync.run();
    state.ids = ["movies:2", "anime:1"]; // même liste, autre ordre
    await sync.run();
    state.ids = [];
    await sync.run();
    expect(send.mock.calls).toEqual([[["anime:1", "movies:2"]], [[]]]);
  });

  it("envoie aussi un titre ajouté pendant l'envoi", async () => {
    const { state, send, sync } = setup(["anime:1"]);
    send.mockImplementationOnce(async () => { state.ids = ["anime:1", "anime:2"]; });
    await sync.run();
    expect(send).toHaveBeenLastCalledWith(["anime:1", "anime:2"]);
  });

  it("retente après un échec, en ne le signalant qu'une fois", async () => {
    const { send, log, sync } = setup(["anime:1"]);
    send.mockRejectedValueOnce("hors ligne").mockRejectedValueOnce("hors ligne");
    await sync.run();
    await sync.run();
    await sync.run();
    expect(send).toHaveBeenCalledTimes(3);
    expect(log.mock.calls.map((c) => c[1])).toEqual(["warn", "success"]);
  });
});
