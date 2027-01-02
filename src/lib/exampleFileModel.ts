// exampleFileModel.ts — quel fichier sert d'exemple, logique pure.

/** Choix fait dans une page, et fichier visé dans la file à ce moment-là. */
export interface ExampleChoice { path: string; selected: string | null }

/**
 * Le choix fait dans une page tient tant que le fichier est dans la file et qu'aucun autre n'y a été visé depuis ;
 * sinon le fichier visé dans la file, sinon le premier.
 */
export function resolveExample(paths: readonly string[], choice: ExampleChoice | null, selected: string | null): string | null {
  if (choice && paths.includes(choice.path) && (selected === null || selected === choice.selected)) return choice.path;
  if (selected !== null && paths.includes(selected)) return selected;
  return paths[0] ?? null;
}

/** Fichier précédent ou suivant ; `null` au bout de la liste. */
export function stepExample(paths: readonly string[], current: string | null, delta: -1 | 1): string | null {
  const i = current === null ? -1 : paths.indexOf(current);
  return i < 0 ? null : (paths[i + delta] ?? null);
}
