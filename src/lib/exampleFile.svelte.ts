// exampleFile.svelte.ts — fichier de la file pris en exemple par les pages de Nommage et d'Encodage (ALE-172).
// Un seul choix, partagé par toutes ces pages : il reste le même d'un onglet à l'autre. Le changer ne touche ni aux
// réglages ni à la file. Lire dans un `$derived` : la file et la sélection sont réactives.

import { encoder } from "#lib/stores/encoder.svelte";
import { inspector } from "#lib/stores/app/inspector.store.svelte";
import { resolveExample, stepExample, type ExampleChoice } from "#lib/exampleFileModel";

class ExampleFile {
  #choice = $state<ExampleChoice | null>(null);
  /** Fichier visé dans la file : fiche ouverte, sinon ligne ciblée ou sélectionnée. */
  #selected = $derived(encoder.selectedDetailPath ?? inspector.focusedPath ?? inspector.targets[0] ?? null);

  /** Fichiers qui peuvent servir d'exemple : ceux dont le nom a été lu. */
  files = $derived(encoder.files.filter((f) => f.cleaned));
  #path = $derived(resolveExample(this.files.map((f) => f.path), this.#choice, this.#selected));
  /** Fichier pris en exemple ; `null` si la file est vide. */
  file = $derived(this.files.find((f) => f.path === this.#path) ?? null);
  index = $derived(this.files.findIndex((f) => f.path === this.#path));

  choose(path: string) { this.#choice = { path, selected: this.#selected }; }
  step(delta: -1 | 1) {
    const next = stepExample(this.files.map((f) => f.path), this.#path, delta);
    if (next) this.choose(next);
  }
}

export const exampleFile = new ExampleFile();
