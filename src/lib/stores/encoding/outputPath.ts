// outputPath.ts — une sortie ne vise jamais son propre fichier source. Avec « Nom d'origine » dans le même dossier et la
// même extension, les deux noms seraient identiques : la sortie prend « (1) » au lieu d'être refusée.

const same = (a: string, b: string) => a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase();
const splitExt = (path: string): [string, string] => {
  const m = /^(.*[^\\/])(\.[^.\\/]+)$/.exec(path);
  return m ? [m[1], m[2]] : [path, ""];
};

/** `wanted`, ou « nom (1).ext » si c'est le fichier source. */
export function avoidSource(source: string, wanted: string): string {
  if (!same(source, wanted)) return wanted;
  const [stem, ext] = splitExt(wanted);
  return `${stem} (1)${ext}`;
}

/** Chemin sans le « (1) » posé par `avoidSource` ; toute autre sortie est rendue telle quelle. */
export function plainOutput(source: string, output: string): string {
  const [stem, ext] = splitExt(output);
  if (!stem.endsWith(" (1)")) return output;
  const plain = stem.slice(0, -4) + ext;
  return same(source, plain) ? plain : output;
}

/** « (1) » a-t-il été ajouté parce que l'original porte déjà ce nom ? */
export const isBesideSource = (source: string, output: string): boolean => plainOutput(source, output) !== output;

/** Même sortie dans un autre dossier : le « (1) » n'est gardé, ou ajouté, que si elle y rencontre la source. */
export function moveOutput(source: string, output: string, dir: string): string {
  const name = plainOutput(source, output).split(/[\\/]/).pop() ?? "";
  return avoidSource(source, `${dir.replace(/[\\/]+$/, "")}\\${name}`);
}
