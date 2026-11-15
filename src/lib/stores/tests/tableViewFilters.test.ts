import { describe, it, expect, beforeEach } from "vitest";
import { tableView, defaultTableFilters } from "../../fileTable/tableView.store.svelte";

describe("tableView.filters", () => {
  beforeEach(() => tableView.resetFilters());

  it("tableView.filters", () => {
    const resetBeforeTest = () => {
      tableView.resetFilters();
    };
    // starts with every filter off
    {
      resetBeforeTest();
      expect(tableView.filters).toEqual({ text: "", status: "all", codec: "all", resolution: "all", preset: "all" });
    }
    // keeps the filters between two table mounts (tab switch)
    {
      resetBeforeTest();
      tableView.filters = { ...defaultTableFilters(), text: "dune", status: "done", codec: "hevc" };
      // Remontage du tableau : il relit le store.
      expect(tableView.filters).toMatchObject({ text: "dune", status: "done", codec: "hevc" });
    }
    // resetFilters clears them
    {
      resetBeforeTest();
      tableView.filters = { ...defaultTableFilters(), status: "error" };
      tableView.resetFilters();
      expect(tableView.filters).toEqual(defaultTableFilters());
    }
    // is not part of the persisted snapshot
    {
      resetBeforeTest();
      tableView.filters = { ...defaultTableFilters(), text: "x" };
      expect(Object.keys(tableView.snapshot()).sort()).toEqual(["groupBy", "sort"]);
    }
  });
});
