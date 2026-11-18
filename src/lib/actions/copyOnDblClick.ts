// copyOnDblClick — action Svelte : un double-clic sur l'élément copie un texte et confirme par une notice.
// Pour un texte d'affichage (titre de l'inspecteur…) qui n'est pas un contrôle : pas de rôle interactif ajouté,
// le texte reste sélectionnable ; l'infobulle de l'élément annonce le geste.
import { notice } from "#lib/stores/app/notice.svelte";
import { appLog } from "#lib/stores/app/appLog";

export interface CopyOnDblClick {
  /** Texte copié (lu au moment du double-clic). */
  text: () => string;
  /** Message de confirmation (« Titre copié »). */
  done?: string;
}

export function copyOnDblClick(node: HTMLElement, params: CopyOnDblClick) {
  let p = params;
  async function onDbl(e: MouseEvent) {
    const text = p.text().trim();
    if (!text) return;
    e.preventDefault();
    window.getSelection()?.removeAllRanges();
    try {
      await navigator.clipboard.writeText(text);
      notice.show(p.done ?? "Copié");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
      notice.show("Copie impossible : presse-papiers indisponible");
    }
  }
  node.addEventListener("dblclick", onDbl);
  return {
    update(next: CopyOnDblClick) { p = next; },
    destroy() { node.removeEventListener("dblclick", onDbl); },
  };
}
