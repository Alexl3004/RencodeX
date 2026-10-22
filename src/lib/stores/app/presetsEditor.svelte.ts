// presetsEditor.svelte.ts — demande « ouvre l'éditeur de préréglage » venue d'ailleurs (recherche,
// palette). Les groupes Audio et Conteneur n'existent que dans l'éditeur : naviguer vers eux doit
// d'abord l'ouvrir. L'onglet Préréglages consomme la demande (monté ou non au moment de l'appel).

export const presetsEditorRequest = $state({ pending: false });

export function requestPresetsEditor(): void {
  presetsEditorRequest.pending = true;
}
