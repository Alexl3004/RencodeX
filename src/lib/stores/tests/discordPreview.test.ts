import { describe, it, expect } from "vitest";
import {
  renderDiscordMarkdown, formatRelative, embedColorHex, previewTimeLabel, layoutFields, escapeHtml,
} from "../prefs/discordPreview";

const NOW = 1_800_000_000;

describe("renderDiscordMarkdown", () => {
  it("code inline, gras et retours à la ligne", () => {
    expect(renderDiscordMarkdown("`a.mkv`\nFichier 2 sur 5")).toBe('<code class="dc-code">a.mkv</code><br>Fichier 2 sur 5');
    expect(renderDiscordMarkdown("██░░ **42.5%**")).toBe("██░░ <strong>42.5%</strong>");
  });

  it("bloc de code : contenu littéral, jamais interprété", () => {
    const html = renderDiscordMarkdown("```\n**pas gras** <b>x</b>\n```");
    expect(html).toBe('<pre class="dc-pre">**pas gras** &lt;b&gt;x&lt;/b&gt;</pre>');
  });

  it("échappe le HTML venant d'un nom de fichier ou d'une note", () => {
    const html = renderDiscordMarkdown('`<img src=x onerror=alert(1)>` <script>x</script> "q" & co');
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&quot;q&quot; &amp; co");
  });

  it("horodatage relatif <t:…:R> → texte lisible", () => {
    expect(renderDiscordMarkdown(`<t:${NOW - 960}:R>`, NOW)).toBe('<span class="dc-time">il y a 16 minutes</span>');
  });

  it("gras mal formé ou backticks non fermés restent du texte", () => {
    expect(renderDiscordMarkdown("**ouvert")).toBe("**ouvert");
    expect(renderDiscordMarkdown("un ` seul")).toBe("un ` seul");
    expect(renderDiscordMarkdown("")).toBe("");
  });
});

describe("formatRelative", () => {
  it("passé et futur, singulier / pluriel", () => {
    expect(formatRelative(10)).toBe("il y a quelques secondes");
    expect(formatRelative(60)).toBe("il y a 1 minute");
    expect(formatRelative(960)).toBe("il y a 16 minutes");
    expect(formatRelative(7200)).toBe("il y a 2 heures");
    expect(formatRelative(3 * 86400)).toBe("il y a 3 jours");
    expect(formatRelative(-600)).toBe("dans 10 minutes");
  });
});

describe("embedColorHex", () => {
  it("entier → #rrggbb, valeur invalide → gris", () => {
    expect(embedColorHex(0x2ecc71)).toBe("#2ecc71");
    expect(embedColorHex(0x0000ff)).toBe("#0000ff");
    expect(embedColorHex(undefined)).toBe("#4f545c");
    expect(embedColorHex(-1)).toBe("#4f545c");
    expect(embedColorHex(NaN)).toBe("#4f545c");
  });
});

describe("previewTimeLabel", () => {
  it("date invalide ou absente → chaîne vide", () => {
    expect(previewTimeLabel(undefined)).toBe("");
    expect(previewTimeLabel("n'importe quoi")).toBe("");
    expect(previewTimeLabel("2026-10-16T14:32:00Z")).toMatch(/^aujourd'hui à \d{2}:\d{2}$/);
  });
});

describe("layoutFields", () => {
  it("regroupe les champs inline par 3, les autres en pleine largeur", () => {
    const f = (name: string, inline: boolean) => ({ name, value: "v", inline });
    const rows = layoutFields([f("a", true), f("b", true), f("c", true), f("d", true), f("e", false), f("g", true)]);
    expect(rows.map((r) => r.map((x) => x.name))).toEqual([["a", "b", "c"], ["d"], ["e"], ["g"]]);
    expect(layoutFields([])).toEqual([]);
  });
});

describe("escapeHtml", () => {
  it("échappe les 5 caractères sensibles", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});
