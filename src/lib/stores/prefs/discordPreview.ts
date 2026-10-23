// discordPreview.ts — rendu de l'aperçu des notifications Discord (Paramètres › Bot Discord › Notifications).
//
// Le message affiché vient du backend (`preview_discord_embed`) : c'est exactement celui que
// Discord recevrait. Ce module ne fait que l'habiller (Markdown Discord minimal → HTML sûr).
// Tout texte est échappé AVANT d'être mis en forme : la sortie peut aller dans `{@html}`.

export type DiscordEmbedField = { name: string; value: string; inline?: boolean };

export type DiscordEmbed = {
  title?: string;
  description?: string;
  /** Couleur de la barre latérale, entier 0xRRGGBB. */
  color?: number;
  fields?: DiscordEmbedField[];
  footer?: { text: string };
  /** ISO 8601. */
  timestamp?: string;
};

export type DiscordPayload = { content?: string; embeds?: DiscordEmbed[] };

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const plural = (n: number, unit: string) => `${n} ${unit}${n > 1 ? "s" : ""}`;

/** Écart en secondes (positif = passé) → « il y a 16 minutes » / « dans 2 heures ». */
export function formatRelative(diffSec: number): string {
  const abs = Math.abs(diffSec);
  const past = diffSec >= 0;
  let text: string;
  if (abs < 45) text = "quelques secondes";
  else if (abs < 3600) text = plural(Math.max(1, Math.round(abs / 60)), "minute");
  else if (abs < 86400) text = plural(Math.round(abs / 3600), "heure");
  else text = plural(Math.round(abs / 86400), "jour");
  return past ? `il y a ${text}` : `dans ${text}`;
}

const TOKEN = /(<t:\d+(?::[tTdDfFR])?>|\*\*[^*\n]+\*\*)/;
const TIMESTAMP = /^<t:(\d+)(?::([tTdDfFR]))?>$/;

/** Texte hors code : `**gras**`, horodatages `<t:…>` et retours à la ligne. */
function renderPlain(text: string, nowSec: number): string {
  return text
    .split(TOKEN)
    .map((tok) => {
      const ts = TIMESTAMP.exec(tok);
      if (ts) {
        const when = Number(ts[1]);
        if (ts[2] === "R" || ts[2] === undefined) {
          return `<span class="dc-time">${escapeHtml(formatRelative(nowSec - when))}</span>`;
        }
        const d = new Date(when * 1000);
        const label = ["t", "T"].includes(ts[2])
          ? d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
          : d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
        return `<span class="dc-time">${escapeHtml(label)}</span>`;
      }
      if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
        return `<strong>${escapeHtml(tok.slice(2, -2))}</strong>`;
      }
      return escapeHtml(tok).replace(/\n/g, "<br>");
    })
    .join("");
}

/** Markdown Discord (code inline, bloc de code, gras, horodatage relatif) → HTML échappé. */
export function renderDiscordMarkdown(text: string, nowSec: number = Math.floor(Date.now() / 1000)): string {
  return text
    .split(/(```[\s\S]*?```|`[^`\n]+`)/)
    .map((seg) => {
      if (seg.startsWith("```") && seg.endsWith("```") && seg.length >= 6) {
        const inner = seg.slice(3, -3).replace(/^\n/, "").replace(/\n$/, "");
        return `<pre class="dc-pre">${escapeHtml(inner)}</pre>`;
      }
      if (seg.length > 2 && seg.startsWith("`") && seg.endsWith("`")) {
        return `<code class="dc-code">${escapeHtml(seg.slice(1, -1))}</code>`;
      }
      return renderPlain(seg, nowSec);
    })
    .join("");
}

/** Couleur de la barre latérale d'un embed → `#rrggbb` (gris Discord si absente). */
export function embedColorHex(color: number | undefined): string {
  if (typeof color !== "number" || !Number.isFinite(color) || color < 0 || color > 0xffffff) return "#4f545c";
  return `#${Math.trunc(color).toString(16).padStart(6, "0")}`;
}

/** « aujourd'hui à 14:32 » à partir de l'horodatage de l'embed. */
export function previewTimeLabel(iso: string | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  return `aujourd'hui à ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
}

/** Les champs `inline` consécutifs forment des rangées de 3 (comme Discord) ; les autres sont pleine largeur. */
export function layoutFields(fields: DiscordEmbedField[]): DiscordEmbedField[][] {
  const rows: DiscordEmbedField[][] = [];
  let current: DiscordEmbedField[] = [];
  const flush = () => { if (current.length) { rows.push(current); current = []; } };
  for (const f of fields) {
    if (f.inline) {
      current.push(f);
      if (current.length === 3) flush();
    } else {
      flush();
      rows.push([f]);
    }
  }
  flush();
  return rows;
}
