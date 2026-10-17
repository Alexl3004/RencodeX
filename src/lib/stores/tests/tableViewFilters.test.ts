import { describe, it, expect, beforeEach } from "vitest";
import { tableView, defaultTableFilters } from "../../fileTable/tableView.store.svelte";

describe("tableView.filters", () => {
  beforeEach(() => tableView.resetFilters());

  it("starts with every filter off", () => {
    expect(tableView.filters).toEqual({ text: "", status: "all", codec: "all", resolution: "all", preset: "all" });
  });

  it("keeps the filters between two table mounts (tab switch)", () => {
    tableView.filters = { ...defaultTableFilters(), text: "dune", status: "done", codec: "hevc" };
    // Remontage du tableau : il relit le store.
    expect(tableView.filters).toMatchObject({ text: "dune", status: "done", codec: "hevc" });
  });

  it("resetFilters clears them", () => {
    tableView.filters = { ...defaultTableFilters(), status: "error" };
    tableView.resetFilters();
    expect(tableView.filters).toEqual(defaultTableFilters());
  });

  it("is not part of the persisted snapshot", () => {
    tableView.filters = { ...defaultTableFilters(), text: "x" };
    expect(Object.keys(tableView.snapshot()).sort()).toEqual(["colWidths", "sort"]);
  });
});
