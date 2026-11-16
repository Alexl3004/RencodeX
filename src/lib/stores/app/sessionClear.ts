// sessionClear.ts — « Vider la session » : retire tous les fichiers, le résumé et le journal, puis remet le dossier de
// sortie par défaut. Entre dans l'historique commun (Ctrl+Z / Ctrl+Maj+Z). Bloqué pendant un encodage / une extraction.
//   · clearSessionNow : sans question (les menus demandent la confirmation dans le menu lui-même) ;
//   · requestClearSession : avec la fenêtre de confirmation (raccourci clavier, palette).

import { encoder } from "#lib/stores/encoder.svelte";
import { clearConfirm } from "#lib/stores/app/clearConfirm.svelte";

export function sessionBusy(): boolean {
  return encoder.encoding || encoder.extractingSubs;
}

export async function clearSessionNow(): Promise<void> {
  if (sessionBusy()) return;
  const count = encoder.files.length;
  const prevDir = encoder.outputDir;
  // Pas d'annulation possible en plein encodage (recordHistory retourne alors null).
  const entry = count > 0
    ? encoder.recordHistory(`Session vidée (${count} fichier${count > 1 ? "s" : ""})`, () => { encoder.outputDir = prevDir; })
    : null;
  encoder.clearSession();
  try {
    await encoder.resetOutputDirToDefault();
  } catch { /* silently ignore */ }
  if (entry !== null) {
    encoder.log(`Session vidée — ${count} fichier${count > 1 ? "s" : ""} retiré${count > 1 ? "s" : ""} (Ctrl+Z pour annuler)`, "info");
  }
}

export async function requestClearSession(): Promise<void> {
  if (sessionBusy()) return;
  if (!(await clearConfirm.ask("session", encoder.files.length))) return;
  await clearSessionNow(); // un encodage a pu démarrer pendant que la fenêtre était ouverte : revérifié dedans
}
