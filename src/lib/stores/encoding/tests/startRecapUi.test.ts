import { describe, expect, it } from "vitest";
import { startRecapUi } from "../startRecapUi.svelte";
import type { PreflightItem } from "../preflight";

const item = (severity: PreflightItem["severity"]): PreflightItem => ({ id: "nvenc", severity, title: "t", lines: [], more: 0 });
const open = () =>
  startRecapUi.ask({ rows: [], options: [], preflight: null, estimate: null, moveDir: "_originals" });

describe("startRecapUi.setPreflightItem", () => {
  it("ajoute, remplace puis retire un point sans remplacer la revue ouverte", () => {
    const p = open();
    const before = startRecapUi.current;
    startRecapUi.setPreflightItem("nvenc", item("info"));
    expect(startRecapUi.current?.preflight).toMatchObject({ level: "info", items: [{ severity: "info" }] });
    startRecapUi.setPreflightItem("nvenc", item("error"));
    expect(startRecapUi.current?.preflight?.items).toHaveLength(1);
    expect(startRecapUi.current?.preflight?.level).toBe("error");
    startRecapUi.setPreflightItem("nvenc", null);
    expect(startRecapUi.current?.preflight).toEqual({ level: "ok", items: [] });
    // Même objet : la revue ne se ré-amorce pas (ordre, cases cochées gardés).
    expect(startRecapUi.current).toBe(before);
    startRecapUi.close();
    return p;
  });

  it("garde les autres points et ne fait rien sans revue ouverte", () => {
    const p = open();
    startRecapUi.current!.preflight = { level: "warn", items: [{ id: "disk", severity: "warn", title: "d", lines: [], more: 0 }] };
    startRecapUi.setPreflightItem("nvenc", item("error"));
    expect(startRecapUi.current?.preflight?.items.map((i) => i.id)).toEqual(["disk", "nvenc"]);
    startRecapUi.close();
    startRecapUi.setPreflightItem("nvenc", item("error"));
    expect(startRecapUi.current).toBeNull();
    return p;
  });
});
