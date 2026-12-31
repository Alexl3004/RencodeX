// Installe le bot du calendrier : vérifie son token et le salon, envoie les logos des plateformes, enregistre les
// secrets dans Cloudflare, puis relie les boutons au Worker. À lancer après `npm run deploy`.
// Le token n'est ni affiché ni écrit sur le disque.
//
// `npm run fusionner` : même chose avec le bot de l'application, qui devient le seul bot. Ses commandes passent alors par
// le Worker, donc par le relais : l'application installée doit savoir s'y connecter (version après 2.4.0).
// Retour en arrière : vider « Interactions Endpoint URL » du bot de l'application dans le portail Discord, puis relancer
// `npm run secrets` avec l'ancien bot du calendrier.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { emojiName } from "./calendar.js";
import { PLATFORMS, tmdb } from "./sources.js";
import { channelId, cleanToken, discord } from "./worker.js";

/** Adresse affichée par `npm run deploy`. */
const WORKER_URL = process.env.WORKER_URL ?? "https://rencodex-release-calendar.rencodex.workers.dev";
/** Voir le salon, envoyer des messages, intégrer des liens. */
const PERMISSIONS = 1024 + 2048 + 16384;
/** Commandes enregistrées par le bot de l'application : elles le reconnaissent à coup sûr. */
const APP_COMMANDS = ["panel", "skip", "queue"];
/** Plateformes propres aux animes, absentes de PLATFORMS (identifiants du catalogue TMDB). */
const ANIME_PLATFORMS = [{ name: "Crunchyroll", provider: 283 }, { name: "ADN", provider: 415 }];

/** Bot unique : celui de l'application sert aussi au calendrier. */
const FUSION = process.argv.includes("--fusion");
const CHANNEL_ARG = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "";

let hidden = false;
const output = new Writable({
  write(chunk, _, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const terminal = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
const lines = terminal[Symbol.asyncIterator]();

async function ask(question, secret = false) {
  process.stdout.write(question);
  hidden = secret;
  const { value = "", done } = await lines.next();
  hidden = false;
  if (done) throw new Error("Saisie interrompue");
  if (secret) process.stdout.write("\n");
  return value.trim();
}

const HINTS = {
  50001: "le bot n'a pas accès au salon : l'inviter avec le lien ci-dessus, ou lui donner « Voir le salon »",
  50013: "il manque au bot « Envoyer des messages » ou « Intégrer des liens » dans ce salon",
  10003: "ce salon n'existe pas : vérifier l'identifiant",
};
const reason = (r) => HINTS[r.json.code] ?? r.json.message ?? `HTTP ${r.status}`;

/** Dit ce qui a été collé à la place du token, sans jamais l'afficher. */
function wrongPaste(value) {
  if (/^[\w-]{20,}\.[\w-]{5,}\.[\w-]{20,}$/.test(value)) return null;
  if (/^\d{17,20}$/.test(value)) return "c'est un identifiant (application ou salon)";
  if (/^[0-9a-f]{64}$/.test(value)) return "c'est la clé publique de l'application";
  if (/^[\w-]{32}$/.test(value)) return "c'est probablement le secret client (onglet OAuth2)";
  if (/^https?:/.test(value)) return "c'est un lien";
  if (value.length < 5) return "le collage n'a pas fonctionné : essayer un clic droit";
  return `${value.length} caractères, sans la forme attendue`;
}

async function readApplication(token) {
  const app = await discord(token, "GET", "/applications/@me");
  if (app.status === 401) throw new Error("Token refusé par Discord : il a été remplacé depuis, ou mal copié");
  if (!app.ok) throw new Error(`Discord : ${reason(app)}`);
  return app.json;
}

async function checkChannel(token, app, id) {
  const channel = await discord(token, "GET", `/channels/${id}`);
  if (!channel.ok) throw new Error(`Salon refusé : ${reason(channel)}`);

  // Relier le bot de RenCodeX sans le relais couperait ses commandes : seulement à la demande (`npm run fusionner`).
  const commands = await discord(token, "GET", `/applications/${app.id}/guilds/${channel.json.guild_id}/commands`);
  const names = commands.ok ? commands.json.map((c) => c.name) : [];
  const appBot = app.name === "RenCodeX" || APP_COMMANDS.every((name) => names.includes(name));
  if (appBot && !FUSION) {
    throw Object.assign(new Error("C'est le bot de l'application RenCodeX. Utiliser le token du bot dédié au calendrier, ou « npm run fusionner » pour n'en garder qu'un."), { fatal: true });
  }
  if (!appBot && FUSION) throw Object.assign(new Error("Ce n'est pas le bot de l'application RenCodeX : copier le token du bot qui répond à /status."), { fatal: true });

  const sent = await discord(token, "POST", `/channels/${id}/messages`, {
    embeds: [{ description: "Vérification du calendrier : ce message va disparaître." }],
    allowed_mentions: { parse: [] },
  });
  if (!sent.ok) throw new Error(`Salon refusé : ${reason(sent)}`);
  await discord(token, "DELETE", `/channels/${id}/messages/${sent.json.id}`);
}

/** Redemande tant que le salon n'est pas utilisable : token à recoller sinon. `npm run secrets -- <salon>` évite la question. */
async function askChannel(token, app) {
  let answer = CHANNEL_ARG;
  for (;;) {
    while (!answer) answer = await ask("Identifiant ou lien du salon : ");
    let id = null;
    try {
      id = channelId(answer);
      await checkChannel(token, app, id);
      return id;
    } catch (e) {
      if (e.fatal) throw e;
      console.log(`✘ ${id ? e.message : "Ce n'est pas un salon : coller son identifiant (17 à 20 chiffres) ou son lien"}`);
      answer = id ? (await ask("  Corrige puis appuie sur Entrée pour réessayer, ou colle un autre salon : ")) || id : "";
    }
  }
}

/** Logos fournis par TMDB, enregistrés comme emojis du bot. Facultatif : sans logo, le nom est écrit en toutes lettres. */
async function uploadLogos(token, app) {
  const vars = new URL(".dev.vars", import.meta.url);
  if (existsSync(vars)) process.loadEnvFile(vars);
  const key = process.env.TMDB_API_KEY;
  const existing = await discord(token, "GET", `/applications/${app.id}/emojis`);
  if (!existing.ok) throw new Error(reason(existing));
  const known = new Set(existing.json.items.map((e) => e.name));
  const missing = [...PLATFORMS, ...ANIME_PLATFORMS].filter((p) => !known.has(emojiName(p.name)));
  if (!missing.length) return 0;

  const catalog = await tmdb(key, "/watch/providers/tv", { watch_region: "FR" });
  const logos = new Map(catalog.results.map((p) => [p.provider_id, p.logo_path]));
  let added = 0;
  for (const { name, provider } of missing) {
    const image = logos.get(provider) && (await fetch(`https://image.tmdb.org/t/p/w92${logos.get(provider)}`));
    if (!image?.ok) continue;
    const data = `data:${image.headers.get("Content-Type")};base64,${Buffer.from(await image.arrayBuffer()).toString("base64")}`;
    const created = await discord(token, "POST", `/applications/${app.id}/emojis`, { name: emojiName(name), image: data });
    if (created.ok) added++;
    else console.warn(`  logo ${name} non ajouté : ${reason(created)}`);
  }
  return added;
}

function saveSecrets(secrets) {
  const wrangler = fileURLToPath(new URL("node_modules/wrangler/bin/wrangler.js", import.meta.url));
  const saved = spawnSync(process.execPath, [wrangler, "secret", "bulk"], {
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    input: JSON.stringify(secrets),
    stdio: ["pipe", "ignore", "inherit"],
  });
  if (saved.status !== 0) throw new Error("Cloudflare n'a pas enregistré les secrets");
}

/** Discord appelle le Worker pour vérifier sa réponse : la nouvelle clé peut mettre quelques secondes à y arriver. */
async function linkButtons(token) {
  for (let attempt = 1; ; attempt++) {
    const linked = await discord(token, "PATCH", "/applications/@me", { interactions_endpoint_url: WORKER_URL });
    if (linked.ok) return;
    if (attempt === 6) throw new Error(`Boutons non reliés : ${linked.json.errors ? JSON.stringify(linked.json.errors) : reason(linked)}`);
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}

async function main() {
  if (FUSION) {
    console.log("Dans RenCodeX : Paramètres › Bot Discord › Calendrier des sorties doit afficher « Relais : Connecté ».\nSans lui, les commandes d'encodage ne répondraient plus.");
    if (!/^o(ui)?$/i.test(await ask("Est-ce le cas ? (oui / non) : "))) throw new Error("Rien n'a été changé");
  }
  const token = cleanToken(await ask(`Token du bot ${FUSION ? "de l'application" : "du calendrier"} (rien ne s'affiche) : `, true));
  if (!token) throw new Error("Rien n'a été collé : essayer un clic droit dans la fenêtre");
  const wrong = wrongPaste(token);
  if (wrong) throw new Error(`Ce n'est pas le token du bot : ${wrong}. Il se copie dans l'onglet « Bot », juste après « Réinitialiser le token ».`);
  const app = await readApplication(token);
  console.log(`✔ Token valide : « ${app.name} »`);
  console.log(`\nSi ce bot n'est pas encore sur ton serveur, invite-le avec ce lien :\nhttps://discord.com/oauth2/authorize?client_id=${app.id}&scope=bot&permissions=${PERMISSIONS}\n`);

  const channel = await askChannel(token, app);
  console.log("✔ Salon accessible : message de test envoyé puis supprimé");

  try {
    console.log(`✔ Logos des plateformes : ${await uploadLogos(token, app)} ajoutés`);
  } catch (e) {
    console.warn(`  Logos non ajoutés (${e.message}) : les plateformes seront écrites en toutes lettres`);
  }

  saveSecrets({ DISCORD_BOT_TOKEN: token, DISCORD_CHANNEL_ID: channel, DISCORD_PUBLIC_KEY: app.verify_key });
  console.log("✔ Secrets enregistrés dans Cloudflare");
  await linkButtons(token);
  console.log("✔ Boutons reliés : le message arrive au prochain passage (h:05, h:20, h:35 ou h:50)");
}

try {
  await main();
} catch (e) {
  console.error(`✘ ${e.message}`);
  process.exitCode = 1;
} finally {
  terminal.close();
}
