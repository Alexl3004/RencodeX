// presetsEditor.svelte.ts — demande « ouvre l'éditeur de préréglage » venue d'ailleurs (recherche,
// palette, menu Encodage › Presets). Les groupes Audio et Conteneur n'existent que dans l'éditeur : naviguer vers eux
// doit d'abord l'ouvrir. L'onglet Préréglages consomme la demande (monté ou non au moment de l'appel).
//   - `requestPresetsEditor` : ouvre l'éditeur sur le préréglage courant (ou en création s'il n'y en a pas) ;
//   - `requestNewPreset`     : force l'éditeur en CRÉATION, quel que soit `activePresetId` (« Créer un preset… »).

export const presetsEditorRequest = $state({ pending: false, create: false });

// Vue « Attribution automatique » de Préréglages (lot 4) : demandée par « Configurer… » du menu et par la modale.
export const presetsAutoRequest = $state({ pending: false });

export function requestPresetsAuto(): void {
  presetsAutoRequest.pending = true;
}

export function requestPresetsEditor(): void {
  presetsEditorRequest.pending = true;
  presetsEditorRequest.create = false;
}

export function requestNewPreset(): void {
  presetsEditorRequest.pending = true;
  presetsEditorRequest.create = true;
}
