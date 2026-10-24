import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { revealElement } from "../searchHighlight";

type Attrs = Record<string, string>;

function stubDom(attrs: Attrs = {}, activeElement: unknown = null) {
  vi.stubGlobal("document", {
    documentElement: { getAttribute: (k: string) => attrs[k] ?? null },
    activeElement,
  });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "1" }));
}

function fakeEl() {
  const classes = new Set<string>();
  const scrolls: ScrollIntoViewOptions[] = [];
  return {
    offsetWidth: 0,
    scrollIntoView: (o: ScrollIntoViewOptions) => scrolls.push(o),
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
      contains: (c: string) => classes.has(c),
    },
    scrolls,
    classes,
  };
}
const asEl = (f: ReturnType<typeof fakeEl>) => f as unknown as HTMLElement;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("revealElement", () => {
  it("scroll fluide + surbrillance retirée après la durée réglée", () => {
    stubDom({ "data-hit-ms": "500" });
    const el = fakeEl();
    revealElement(asEl(el), { block: "start" });
    expect(el.scrolls).toEqual([{ block: "start", behavior: "smooth" }]);
    expect(el.classes.has("settings-hit")).toBe(true);
    vi.advanceTimersByTime(499);
    expect(el.classes.has("settings-hit")).toBe(true);
    vi.advanceTimersByTime(2);
    expect(el.classes.has("settings-hit")).toBe(false);
  });

  it("scroll instantané si le défilement fluide est coupé", () => {
    stubDom({ "data-smooth-scroll": "off" });
    const el = fakeEl();
    revealElement(asEl(el));
    expect(el.scrolls[0].behavior).toBe("auto");
  });

  it("scroll instantané si les animations sont coupées (niveau « Aucun »)", () => {
    stubDom({ "data-motion": "none" });
    const el = fakeEl();
    revealElement(asEl(el));
    expect(el.scrolls[0].behavior).toBe("auto");
  });

  it("style « Aucun » : scroll sans surbrillance", () => {
    stubDom({ "data-m-hit": "none" });
    const el = fakeEl();
    revealElement(asEl(el));
    expect(el.scrolls).toHaveLength(1);
    expect(el.classes.size).toBe(0);
  });

  it("centre par défaut", () => {
    stubDom();
    const el = fakeEl();
    revealElement(asEl(el));
    expect(el.scrolls[0].block).toBe("center");
  });

  it("prend le focus depuis un bouton, sans re-scroller", () => {
    stubDom({}, { tagName: "BUTTON" });
    const focused: unknown[] = [];
    const target = { tagName: "INPUT", type: "text", focus: (o: unknown) => focused.push(o) };
    revealElement(asEl(fakeEl()), { focus: target as unknown as HTMLElement });
    expect(focused).toEqual([{ preventScroll: true }]);
  });

  it("ne vole pas le focus si l'utilisateur tape ailleurs", () => {
    stubDom({}, { tagName: "INPUT", type: "text" });
    const focused: unknown[] = [];
    const target = { tagName: "INPUT", type: "text", focus: () => focused.push(1) };
    const el = fakeEl();
    revealElement(asEl(el), { focus: target as unknown as HTMLElement });
    expect(focused).toHaveLength(0);
    expect(el.scrolls).toHaveLength(1); // le scroll et la surbrillance restent
    expect(el.classes.has("settings-hit")).toBe(true);
  });

  it("déplie les <details> repliés qui contiennent l'élément avant de scroller", () => {
    stubDom();
    const el = fakeEl();
    const outer = { open: false, parentElement: null as unknown };
    const inner = { open: false, parentElement: { closest: () => outer } };
    (el as unknown as { closest: () => unknown }).closest = () => inner;
    revealElement(asEl(el));
    expect(inner.open).toBe(true);
    expect(outer.open).toBe(true);
    expect(el.scrolls.length).toBe(1);
  });
});
