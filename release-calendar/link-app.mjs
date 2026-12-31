// Autorise l'application de CE PC à envoyer ses animes au Worker : crée une clé, l'enregistre dans Cloudflare
// (CALENDAR_KEY) et la dépose dans le dossier de l'application, qui la chiffre à sa première lecture.
// À lancer après `npm run deploy`. Relancer la commande remplace la clé : l'ancienne ne vaut plus rien.
// La clé n'est jamais affichée.

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Lu par `src-tauri/src/commands/calendar.rs`. */
const KEY_FILE = "calendar_key";

function main() {
  const folder = join(process.env.APPDATA ?? "", "RenCodeX");
  if (!process.env.APPDATA || !existsSync(folder)) throw new Error("RenCodeX n'a jamais été lancé sur ce PC : dossier de l'application introuvable");
  const key = randomBytes(32).toString("base64url");
  const wrangler = fileURLToPath(new URL("node_modules/wrangler/bin/wrangler.js", import.meta.url));
  const saved = spawnSync(process.execPath, [wrangler, "secret", "bulk"], {
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    input: JSON.stringify({ CALENDAR_KEY: key }),
    stdio: ["pipe", "ignore", "inherit"],
  });
  if (saved.status !== 0) throw new Error("Cloudflare n'a pas enregistré la clé : rien n'a changé sur ce PC");
  writeFileSync(join(folder, KEY_FILE), key);
  console.log("✔ Clé enregistrée. Redémarrer RenCodeX : il envoie ses animes dans la minute, puis à chaque changement.");
}

try {
  main();
} catch (e) {
  console.error(`✘ ${e.message}`);
  process.exitCode = 1;
}
