// check-startup.mjs — lance l'app compilée et vérifie qu'elle démarre vraiment (la 2.5.0 est sortie alors qu'elle ne
// s'ouvrait pas). Utilisé par release.yml avant de rendre une version publique.
//   node scripts/check-startup.mjs [chemin de rencodex.exe]
//
// Réussite : la base est créée ET l'interface est affichée dans la fenêtre. Une fenêtre ouverte ne suffit pas : l'app la
// montre au bout de 5 s même si l'interface n'a pas chargé, et une erreur fatale ouvre sa propre boîte de dialogue.
// Profil temporaire et vide : les réglages et l'historique de ce PC ne sont ni lus ni modifiés.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const TIMEOUT_MS = 90_000;
const exe = resolve(process.argv[2] ?? "src-tauri/target/release/rencodex.exe");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const freePort = () => new Promise((done, fail) => {
  const s = createServer().once("error", fail).listen(0, "127.0.0.1", () => {
    const { port } = s.address();
    s.close(() => done(port));
  });
});

/** Évalue `expression` dans la page ; `null` tant qu'elle n'est pas joignable. */
async function evaluate(port, expression) {
  let ws;
  try {
    const pages = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(2000) })).json();
    const page = pages.find((p) => p.type === "page");
    if (!page) return null;
    ws = new WebSocket(page.webSocketDebuggerUrl);
    return await new Promise((done) => {
      setTimeout(() => done(null), 3000).unref();
      ws.onerror = () => done(null);
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true } }));
      ws.onmessage = (m) => done(JSON.parse(m.data).result?.result?.value ?? null);
    });
  } catch {
    return null;
  } finally {
    ws?.close();
  }
}

if (!existsSync(exe)) {
  console.error(`Application introuvable : ${exe}`);
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), "rencodex-startup-"));
const config = join(dir, "config");
const errorLog = join(config, "startup-error.log");
const port = await freePort();
const debugArg = `--remote-debugging-port=${port}`;
// Sur GitHub, tout tourne en administrateur, et WebView2 ignore alors les variables WEBVIEW2_* : seule une stratégie
// machine est acceptée. Jamais écrite ailleurs, pour ne pas toucher au registre du PC qui lance ce script.
if (process.env.GITHUB_ACTIONS) {
  const key = "HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments";
  execFileSync("reg", ["add", key, "/v", basename(exe), "/t", "REG_SZ", "/d", debugArg, "/f"], { stdio: "inherit" });
}
const started = Date.now();
const app = spawn(exe, [], {
  stdio: "inherit",
  env: {
    ...process.env,
    RENCODEX_CONFIG_DIR: config,
    WEBVIEW2_USER_DATA_FOLDER: join(dir, "webview"),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: debugArg,
  },
});
let ended = null;
app.once("error", (e) => { ended = `lancement impossible (${e.message})`; });
app.once("exit", (code) => { ended ??= `l'app s'est fermée toute seule (code ${code})`; });

/** Raison de l'échec, ou `null` si l'app a démarré. */
async function check() {
  let ui = null;
  while (Date.now() - started < TIMEOUT_MS) {
    if (existsSync(errorLog)) return `erreur au démarrage\n${readFileSync(errorLog, "utf8")}`;
    if (ended) return ended;
    ui = await evaluate(port, "document.querySelectorAll('button').length");
    if (ui > 5 && existsSync(join(config, "data.db"))) return null;
    await sleep(500);
  }
  return `rien d'utilisable après ${TIMEOUT_MS / 1000} s (base créée : ${existsSync(join(config, "data.db")) ? "oui" : "non"}, boutons affichés : ${ui ?? "page injoignable"})`;
}

const failure = await check();
if (!ended) {
  // /T : ferme aussi les processus WebView2 de cette instance.
  try { execFileSync("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* déjà fermée */ }
}
try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* dossier temporaire encore tenu */ }

if (failure) {
  console.error(`Démarrage raté : ${failure}`);
  process.exit(1);
}
console.log(`Démarrage OK en ${((Date.now() - started) / 1000).toFixed(1)} s.`);
process.exit(0);
