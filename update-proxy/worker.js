// RenCodeX — relais d'updater pour dépôt GitHub privé.
//
// Routes :
//   GET /latest.json          -> latest.json de la dernière release, avec les `url`
//                                réécrites vers ce relais
//   GET /asset/<id>/<nom>     -> redirige (302) vers l'URL signée temporaire de
//                                l'asset GitHub (le token ne quitte jamais le relais)
//   GET /notes                -> toutes les releases publiées avec notes, de la plus
//                                récente à la plus ancienne : [{ version, body, published_at }]
//
// Variables : REPO (wrangler.toml, "owner/repo") et GH_TOKEN (secret).

const API = "https://api.github.com";

function ghFetch(env, path, accept = "application/vnd.github+json") {
  return fetch(`${API}/repos/${env.REPO}${path}`, {
    headers: {
      Authorization: `Bearer ${env.GH_TOKEN}`,
      Accept: accept,
      "User-Agent": "rencodex-update-proxy",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    redirect: "manual", // on veut lire le Location, pas suivre la redirection
  });
}

// Retourne l'URL signée (valable quelques minutes) d'un asset de release.
async function signedAssetUrl(env, id) {
  const r = await ghFetch(env, `/releases/assets/${id}`, "application/octet-stream");
  const loc = r.headers.get("location");
  if (r.status !== 302 || !loc) return null;
  return loc;
}

async function handleLatest(request, env) {
  const relRes = await ghFetch(env, "/releases/latest");
  if (!relRes.ok) return new Response("Release introuvable", { status: 502 });
  const release = await relRes.json();

  const assets = release.assets || [];
  const manifest = assets.find((a) => a.name === "latest.json");
  if (!manifest) return new Response("latest.json absent de la release", { status: 404 });

  const signed = await signedAssetUrl(env, manifest.id);
  if (!signed) return new Response("Téléchargement de latest.json impossible", { status: 502 });
  const json = await (await fetch(signed)).json();

  const idByName = new Map(assets.map((a) => [a.name, a.id]));
  const origin = new URL(request.url).origin;

  for (const platform of Object.values(json.platforms || {})) {
    const name = decodeURIComponent(new URL(platform.url).pathname.split("/").pop());
    const id = idByName.get(name);
    if (!id) return new Response(`Asset introuvable pour ${name}`, { status: 502 });
    platform.url = `${origin}/asset/${id}/${encodeURIComponent(name)}`;
  }

  return new Response(JSON.stringify(json), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=60" },
  });
}

async function handleAsset(url, env) {
  const m = url.pathname.match(/^\/asset\/(\d+)\/[^/]+$/);
  if (!m) return new Response("Not found", { status: 404 });
  const signed = await signedAssetUrl(env, m[1]);
  if (!signed) return new Response("Asset introuvable", { status: 404 });
  return Response.redirect(signed, 302);
}

async function handleAllNotes(url, env, ctx) {
  const cache = caches.default;
  const cacheKey = new Request(url.toString());
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const gh = await ghFetch(env, "/releases?per_page=100");
  if (!gh.ok) return new Response("[]", { status: 502 });

  const list = await gh.json();
  const out = [];
  for (const r of list) {
    if (r.draft) continue; // un token avec accès en écriture verrait aussi les brouillons
    const m = /^v(\d+\.\d+\.\d+)$/.exec(r.tag_name ?? "");
    if (!m) continue;
    const body = (r.body ?? "").trim();
    // Vide ou texte par défaut de tauri-action : pas encore rédigé -> ignoré
    if (!body || body.startsWith("See the assets")) continue;
    out.push({ version: m[1], body, published_at: r.published_at ?? null });
  }
  out.sort((a, b) => (Date.parse(b.published_at) || 0) - (Date.parse(a.published_at) || 0));

  const res = new Response(JSON.stringify(out), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=600" },
  });
  ctx.waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
    const url = new URL(request.url);
    if (url.pathname === "/latest.json") return handleLatest(request, env);
    if (url.pathname.startsWith("/asset/")) return handleAsset(url, env);
    if (url.pathname === "/notes") return handleAllNotes(url, env, ctx);
    return new Response("Not found", { status: 404 });
  },
};