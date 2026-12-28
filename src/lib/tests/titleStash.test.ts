import { describe, expect, it } from "vitest";
import { createTitleStash, type TitleHost } from "../titleStash";

class El implements TitleHost {
  private attrs = new Map<string, string>();
  constructor(readonly parentElement: El | null, title?: string) { if (title !== undefined) this.attrs.set("title", title); }
  getAttribute(n: string) { return this.attrs.get(n) ?? null; }
  setAttribute(n: string, v: string) { this.attrs.set(n, v); }
  removeAttribute(n: string) { this.attrs.delete(n); }
  hasAttribute(n: string) { return this.attrs.has(n); }
  get title() { return this.getAttribute("title"); }
}

function tree() {
  const row = new El(null, "Ligne");
  const button = new El(row, "Bouton");
  const icon = new El(button);
  const other = new El(row, "Autre");
  return { row, button, icon, other, stash: createTitleStash<El>() };
}

describe("titleStash", () => {
  it("écarte le title de l'élément survolé ET de ses ancêtres", () => {
    const { row, button, icon, stash } = tree();
    stash.hover(icon);
    expect([row.title, button.title]).toEqual([null, null]);
    expect([stash.titleOf(row), stash.titleOf(button), stash.titleOf(icon)]).toEqual(["Ligne", "Bouton", null]);
  });

  it("rend seulement les title quittés", () => {
    const { row, button, icon, other, stash } = tree();
    stash.hover(icon);
    stash.hover(other);
    expect([row.title, button.title, other.title]).toEqual([null, "Bouton", null]);
    stash.hover(null);
    expect([row.title, button.title, other.title]).toEqual(["Ligne", "Bouton", "Autre"]);
  });

  it("écarte de nouveau un title changé pendant le survol, et rend le nouveau", () => {
    const { button, icon, stash } = tree();
    stash.hover(icon);
    button.setAttribute("title", "Bouton 42 %");
    expect(stash.titleOf(button)).toBe("Bouton 42 %");
    stash.refresh();
    expect(button.title).toBeNull();
    stash.hover(null);
    expect(button.title).toBe("Bouton 42 %");
  });

  it("n'écrase pas un title posé après coup, et laisse title=\"\"", () => {
    const { row, stash } = tree();
    const empty = new El(row, "");
    stash.hover(empty);
    expect(empty.title).toBe("");
    row.setAttribute("title", "Nouvelle");
    stash.hover(null);
    expect(row.title).toBe("Nouvelle");
  });

  it("ne fait rien sans survol", () => {
    const { row, stash } = tree();
    stash.refresh();
    expect(row.title).toBe("Ligne");
  });
});
