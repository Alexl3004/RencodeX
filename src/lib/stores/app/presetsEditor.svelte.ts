// presetsEditor.svelte.ts — demande « ouvre l'éditeur de préréglage » venue d'ailleurs (recherche, palette, menu
// Encodage › Presets, bouton « Modifier » de la liste). L'éditeur vit dans sa propre fenêtre (`encoding-preset-editor`) :
// l'éditeur monté consomme la demande (montée ou non au moment de l'appel).
//   - `requestPresetsEditor` : ouvre l'éditeur sur le préréglage courant (ou en création s'il n'y en a pas) ;
//   - `requestNewPreset`     : force l'éditeur en CRÉATION, quel que soit `activePresetId` (« Créer un préréglage… ») ;
//   - `requestEditPreset`    : ouvre l'éditeur en MODIFICATION du préréglage `id` (« Modifier » de la liste).

export const presetsEditorRequest = $state<{ pending: boolean; create: boolean; editId: string | null }>({
  pending: false, create: false, editId: null,
});

export function requestPresetsEditor(): void {
  presetsEditorRequest.pending = true;
  presetsEditorRequest.create = false;
  presetsEditorRequest.editId = null;
}

export function requestNewPreset(): void {
  presetsEditorRequest.pending = true;
  presetsEditorRequest.create = true;
  presetsEditorRequest.editId = null;
}

export function requestEditPreset(id: string): void {
  presetsEditorRequest.pending = true;
  presetsEditorRequest.create = false;
  presetsEditorRequest.editId = id;
}
