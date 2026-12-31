<!--
  PresetsLibrary — espace Préréglages › Bibliothèque des préréglages (direction A « Bibliothèque »).
    Gauche : bibliothèque (filtre ; « Mes préréglages » puis « Intégrés », intacts compris) — icône, nom, résumé, étoile
             du préréglage par défaut, coche du préréglage actif. Un clic AFFICHE la fiche ; double-clic ou « Utiliser » ACTIVE.
    Droite : la fiche EST l'éditeur (PresetsTab) — onglet « Récap » (tout le préréglage sur une page, comparaison), puis les
             onglets d'édition. « + » crée (assistant dans la fiche), « Modifier » ou un onglet modifie.
  Changer de preset pendant une modification ou une création passe par la garde de l'éditeur (Enregistrer / Ignorer /
  Rester). Actions : mêmes méthodes et confirmations que l'ancienne liste — aucune nouvelle logique de preset.
-->
<script lang="ts">
  import { ask } from "@tauri-apps/plugin-dialog";
  import { CircleCheck, Copy, Ellipsis, EyeOff, FileDown, Pencil, Plus, Star, StarOff, Trash2, Upload } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator, SearchField, SettingStats } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { exportPreset, importPresetFromFile } from "#lib/actions/presetTransfer.svelte";
  import type { EncodePreset } from "#lib/stores/types";
  import { presetTileIcon } from "#lib/stores/encoding/presetIcons";
  import { buildLibrary, type LibraryRow } from "#lib/stores/encoding/presetsListModel";
  import { NO_OUTCOME, outcomeLine, outcomeTitle, presetOutcome } from "#lib/stores/encoding/presetOutcome";
  import { stats } from "#lib/stores/app/stats.svelte";
  import PresetsTab from "./PresetsTab.svelte";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";

  let filter = $state("");
  let viewId = $state<string | null>(null);
  let more = $state<{ x: number; y: number } | null>(null);
  /** Clic droit (ou Maj+F10 / touche Menu) sur une ligne de la bibliothèque : le préréglage est d'abord affiché. */
  let ctx = $state<{ x: number; y: number; row: LibraryRow } | null>(null);
  /** La fiche (lecture / modification / création) : la bibliothèque lui demande de quitter avant de changer de preset. */
  let sheet = $state<ReturnType<typeof PresetsTab> | null>(null);

  const presets = $derived(encoder.allEncodePresets());
  const lib = $derived(buildLibrary({ presets, activeId: encoder.activePresetId, defaultId: encoder.defaultPresetId, filter }));
  const allRows = $derived([...lib.custom, ...lib.builtin]);

  // Direction B : chiffres clés en tête de page (sur toute la bibliothèque, filtre ignoré).
  const libAll = $derived(buildLibrary({ presets, activeId: encoder.activePresetId, defaultId: encoder.defaultPresetId }));
  const pageStats = $derived.by((): StatItem[] => {
    const rows = [...libAll.builtin, ...libAll.custom];
    const active = rows.find((r) => r.active);
    const def = rows.find((r) => r.isDefault);
    const modified = libAll.builtin.filter((r) => r.modified).length;
    return [
      { label: "Préréglages", value: String(rows.length), detail: `${libAll.builtin.length} intégré${libAll.builtin.length > 1 ? "s" : ""} · ${libAll.custom.length} perso`, tone: rows.length ? "ok" : "off" },
      { label: "Utilisé", value: active?.preset.label ?? "Aucun", detail: active ? "Appliqué à tous les fichiers sans préréglage propre" : "Réglages personnalisés, sans préréglage", tone: active ? "ok" : "warn" },
      { label: "Après réinitialisation", value: def?.preset.label ?? "Aucun", detail: "Repris si vous réinitialisez les réglages", tone: def ? "ok" : "off" },
      { label: "Intégrés modifiés", value: String(modified), detail: modified ? "« Réinitialiser » revient à l'origine" : "Tous d'origine", tone: modified ? "warn" : "ok" },
    ];
  });

  // Preset affiché : choix de l'utilisateur s'il existe encore, sinon l'actif, sinon le premier.
  const shownId = $derived(
    viewId && presets.some((p) => p.id === viewId) ? viewId
      : encoder.activePresetId && presets.some((p) => p.id === encoder.activePresetId) ? encoder.activePresetId
      : (presets[0]?.id ?? null),
  );
  const shown = $derived(presets.find((p) => p.id === shownId) ?? null);
  // Ligne du préréglage affiché, calculée à part : il peut être masqué de la liste par le filtre.
  const shownLib = $derived(shown ? buildLibrary({ presets: [shown], activeId: encoder.activePresetId, defaultId: encoder.defaultPresetId }) : null);
  const shownRow = $derived(shownLib ? (shownLib.custom[0] ?? shownLib.builtin[0] ?? null) : null);

  /** Affiche un autre preset : une modification ou une création en cours est d'abord quittée (garde). */
  async function show(id: string) {
    if (id === shownId) return;
    if (sheet && !(await sheet.leave())) return;
    viewId = id;
  }

  // ── Actions (mêmes chemins que l'ancienne liste) ──────────────────────────
  function use(p: EncodePreset) { encoder.applyPreset(p.id); }
  function duplicate(p: EncodePreset) { more = null; encoder.duplicateEncodePreset(p.id); }
  function exportShown(p: EncodePreset) { more = null; void exportPreset(p.id); }
  function toggleDefault(r: LibraryRow) {
    more = null;
    if (r.isDefault) encoder.resetDefaultPreset();
    else encoder.setDefaultPreset(r.preset.id);
  }
  // Sans confirmation : la suppression se défait depuis le message « … · Annuler » (préréglage, défaut, fichiers).
  function remove(r: LibraryRow) {
    more = null;
    const undo = encoder.deleteEncodePreset(r.preset.id);
    if (undo) showUndo(`« ${r.preset.label} » ${r.origin === "builtin" ? "masqué" : "supprimé"}`, undo);
  }
  async function resetBuiltins() {
    more = null;
    const ok = await ask(
      "Les préréglages intégrés modifiés ou masqués reviennent à leur version d'origine. Vos préréglages personnels ne changent pas.",
      { title: "Réinitialiser les préréglages intégrés ?", kind: "warning", okLabel: "Réinitialiser", cancelLabel: "Annuler" },
    );
    if (ok) encoder.restoreBuiltinPresets();
  }
  /** Affiche le préréglage (même garde qu'un clic), puis ouvre le menu ; si l'utilisateur choisit « Rester », pas de menu. */
  async function openCtx(e: MouseEvent, r: LibraryRow) {
    e.preventDefault();
    const at = menuPoint(e);
    await show(r.preset.id);
    if (shownId === r.preset.id) ctx = { ...at, row: r };
  }
  /** Lit la ligne visée AVANT de fermer le menu (le `{@const}` du menu se recalcule une fois `ctx` remis à null). */
  function ctxAct(fn: (r: LibraryRow) => void) {
    if (!ctx) return;
    const r = ctx.row;
    ctx = null;
    fn(r);
  }
  /** Menu « … » de la bibliothèque (maquette L4-01) : créer, importer, réinitialiser les intégrés. */
  let libMore = $state<{ x: number; y: number } | null>(null);
  function openLibMore(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    libMore = libMore ? null : { x: r.right, y: r.bottom + 4 };
  }
  function openMore(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    more = more ? null : { x: r.right, y: r.bottom + 4 };
  }

  // ↑ / ↓ dans la bibliothèque : ligne précédente / suivante (affiche, n'active pas). Écouteur posé en code : la liste
  // n'est pas un élément interactif (pas d'attribut onkeydown sans avertissement a11y).
  let listEl = $state<HTMLElement | null>(null);
  $effect(() => {
    const el = listEl;
    if (!el) return;
    el.addEventListener("keydown", onListKey);
    return () => el.removeEventListener("keydown", onListKey);
  });
  function onListKey(e: KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const i = allRows.findIndex((r) => r.preset.id === shownId);
    const next = allRows[Math.max(0, Math.min(allRows.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
    if (!next) return;
    e.preventDefault();
    void show(next.preset.id).then(() => listEl?.querySelector<HTMLElement>(`[data-preset-id="${shownId}"]`)?.focus());
  }
</script>

{#snippet libRow(r: LibraryRow)}
  {@const Ico = presetTileIcon(r.preset.icon, r.preset.videoMode).component}
  {@const outcome = presetOutcome(r.preset, stats.encodedFiles)}
  <Button
    variant="ghost"
    class="lib-row {r.preset.id === shownId ? 'lib-row--on' : ''}"
    data-preset-id={r.preset.id}
    aria-current={r.preset.id === shownId ? "true" : undefined}
    title={r.active ? `${r.preset.label} — préréglage utilisé` : `${r.preset.label} — double-clic pour l'utiliser`}
    onclick={() => void show(r.preset.id)}
    ondblclick={() => use(r.preset)}
    oncontextmenu={(e) => void openCtx(e, r)}
  >
    <!-- Maquette L4-01 : icône en pastille, nom, résumé technique ; pastilles « Actif » / « Par défaut », « Modifié » à droite.
         Le résultat mesuré sur vos fichiers (absent de la maquette) reste en dernière ligne. -->
    <span class="lib-ico" aria-hidden="true"><Ico class="ico" /></span>
    <span class="lib-text">
      <span class="lib-name">{r.preset.label}</span>
      <span class="lib-tech" title={r.detail}>{r.line}</span>
      <span class={["lib-line", !outcome && "lib-line--none"]} title={outcome ? outcomeTitle(outcome) : undefined}>{outcome ? outcomeLine(outcome) : NO_OUTCOME}</span>
    </span>
    {#if r.active}<span class="lib-pill lib-pill--on">Utilisé</span>{/if}
    {#if r.isDefault && !r.active}<span class="lib-pill" title="Repris si vous réinitialisez les réglages">Après réinitialisation</span>{/if}
    {#if r.modified}<span class="lib-mod">Modifié</span>{/if}
  </Button>
{/snippet}

<!-- Direction B : titre, chiffres clés, puis la bibliothèque et la fiche en deux cartes sur toute la hauteur. -->
<div class="lib-page">
<header class="lib-head">
  <h1>Bibliothèque des préréglages</h1>
  <p>Les préréglages d'encodage : celui utilisé pour encoder, celui repris après une réinitialisation, et le détail de chacun.</p>
</header>
<SettingStats items={pageStats} label="Bibliothèque des préréglages" />
<div class="lib" data-anchor-root>
  <!-- ── Bibliothèque ── -->
  <div class="lib-side">
    <div class="lib-tools">
      <SearchField size="md" class="lib-search" bind:value={filter} placeholder="Filtrer les préréglages" label="Filtrer les préréglages" />
      <Button variant="primary" size="md" class="lib-tool lib-tool--add" title="Créer un préréglage" aria-label="Créer un préréglage" onclick={() => sheet?.create()}><Plus class="ico" /></Button>
      <Button variant="ghost" size="md" class="lib-tool" title="Importer un préréglage" aria-label="Importer un préréglage" onclick={() => void importPresetFromFile()}><Upload class="ico" /></Button>
      <Button variant="ghost" size="md" class="lib-tool" title="Autres actions" aria-label="Autres actions de la bibliothèque" aria-haspopup="menu" aria-expanded={!!libMore} onclick={openLibMore}><Ellipsis class="ico" /></Button>
    </div>
    <!-- Liste : ↑ / ↓ parcourent les préréglages (le clavier passe par les boutons de ligne). -->
    <div class="lib-list" role="group" aria-label="Bibliothèque de préréglages" bind:this={listEl}>
      {#if lib.builtin.length > 0}
        <p class="lib-group">Intégrés</p>
        {#each lib.builtin as r (r.preset.id)}{@render libRow(r)}{/each}
      {/if}
      {#if lib.custom.length > 0}
        <p class="lib-group">Mes préréglages</p>
        {#each lib.custom as r (r.preset.id)}{@render libRow(r)}{/each}
      {/if}
      {#if allRows.length === 0}<p class="lib-empty" role="status">Aucun préréglage ne correspond</p>{/if}
    </div>
    <div class="lib-foot">
      <Button variant="ghost" size="sm" class="lib-reset" onclick={() => void resetBuiltins()}>Réinitialiser les préréglages intégrés…</Button>
    </div>
  </div>

  <!-- ── Fiche : Récap + onglets d'édition (PresetsTab) ── -->
  <div class="sheet">
    {#if shown || presets.length > 0}
      <PresetsTab bind:this={sheet} {shown} onfocus={(id) => { if (id) viewId = id; }}>
        {#snippet viewHead()}
          {#if shown && shownRow}
            {@const Ico = presetTileIcon(shown.icon, shown.videoMode).component}
            <!-- Maquette L4-01 : pastille d'icône, nom, ligne « Intégré · Actif · Par défaut — description » ; actions à droite. -->
            <div class="sheet-head">
              <span class="sheet-ico" aria-hidden="true"><Ico class="ico" /></span>
              <div class="sheet-id">
                <h2 class="sheet-title" title={shown.label}>{shown.label}</h2>
                <p class="sheet-sub">
                  {[shownRow.origin === "builtin" ? "Intégré" : "Personnel", shownRow.active && "Utilisé", shownRow.isDefault && !shownRow.active && "Repris après une réinitialisation", shownRow.modified && "Modifié"].filter(Boolean).join(" · ")}{#if shown.description}{` — ${shown.description}`}{/if}
                </p>
              </div>
              <!-- Groupées : en petite fenêtre, elles passent ensemble sous le nom au lieu de le recouvrir. -->
              <div class="sheet-acts">
              <Button variant="secondary" size="md" onclick={() => sheet?.edit(shown)}><Pencil class="ico" aria-hidden="true" />Modifier</Button>
              <Button variant="secondary" size="md" onclick={() => duplicate(shown)}>Dupliquer</Button>
              <Button variant={shownRow.active ? "secondary" : "primary"} size="md" disabled={shownRow.active} title={shownRow.active ? "Ce préréglage s'applique déjà" : "L'appliquer à tous les fichiers sans préréglage propre"} onclick={() => use(shown)}>{shownRow.active ? "Déjà utilisé" : "Utiliser"}</Button>
              <Button variant="ghost" size="md" class="sheet-more" aria-label="Autres actions" title="Autres actions" aria-haspopup="menu" aria-expanded={!!more} onclick={openMore}>
                <Ellipsis class="ico" aria-hidden="true" />
              </Button>
              </div>
            </div>
          {/if}
        {/snippet}
      </PresetsTab>
    {:else}
      <p class="lib-empty" role="status">Aucun préréglage</p>
    {/if}
  </div>
</div>
</div>

{#if more && shownRow}
  <Menu x={more.x} y={more.y} anchor="element" alignEnd label="Autres actions" onclose={() => (more = null)}>
    <MenuItem onclick={() => exportShown(shownRow.preset)}>Exporter…</MenuItem>
    <MenuItem onclick={() => toggleDefault(shownRow)}>{shownRow.isDefault ? "Ne plus reprendre après réinitialisation" : "Reprendre après réinitialisation"}</MenuItem>
    <MenuSeparator />
    <MenuItem onclick={() => remove(shownRow)}>{shownRow.origin === "builtin" ? "Masquer" : "Supprimer"}</MenuItem>
    <MenuItem onclick={() => void resetBuiltins()}>Réinitialiser les préréglages intégrés…</MenuItem>
  </Menu>
{/if}

{#if libMore}
  <Menu x={libMore.x} y={libMore.y} anchor="element" alignEnd label="Bibliothèque" onclose={() => (libMore = null)}>
    <MenuItem onclick={() => { libMore = null; sheet?.create(); }}><Plus class="ico-sm shrink-0" /> Créer un préréglage</MenuItem>
    <MenuItem onclick={() => { libMore = null; void importPresetFromFile(); }}><Upload class="ico-sm shrink-0" /> Importer…</MenuItem>
    <MenuSeparator />
    <MenuItem onclick={() => { libMore = null; void resetBuiltins(); }}>Réinitialiser les préréglages intégrés…</MenuItem>
  </Menu>
{/if}

{#if ctx}
  {@const r = ctx.row}
  <Menu x={ctx.x} y={ctx.y} label="Préréglage {r.preset.label}" class="ctx-menu" onclose={() => (ctx = null)}>
    <div class="ctx-filename"><span class="truncate" title={r.preset.label}>{r.preset.label}</span></div>
    <div class="ctx-detect-info">{r.detail}</div>
    <MenuSeparator />
    <MenuItem disabled={r.active} note={r.active ? "Déjà utilisé" : undefined} onclick={() => ctxAct((x) => use(x.preset))}>
      <CircleCheck class="ico-sm shrink-0" /> Utiliser
    </MenuItem>
    <MenuItem onclick={() => ctxAct((x) => sheet?.edit(x.preset))}><Pencil class="ico-sm shrink-0" /> Modifier</MenuItem>
    <MenuItem onclick={() => ctxAct((x) => duplicate(x.preset))}><Copy class="ico-sm shrink-0" /> Dupliquer</MenuItem>
    <MenuSeparator />
    <MenuItem onclick={() => ctxAct(toggleDefault)}>
      {#if r.isDefault}<StarOff class="ico-sm shrink-0" /> Ne plus reprendre après réinitialisation{:else}<Star class="ico-sm shrink-0" /> Reprendre après réinitialisation{/if}
    </MenuItem>
    <MenuItem onclick={() => ctxAct((x) => exportShown(x.preset))}><FileDown class="ico-sm shrink-0" /> Exporter…</MenuItem>
    <MenuSeparator />
    <MenuItem danger title="Annulable depuis le message qui suit" onclick={() => ctxAct(remove)}>
      {#if r.origin === "builtin"}<EyeOff class="ico-sm shrink-0" /> Masquer{:else}<Trash2 class="ico-sm shrink-0" /> Supprimer{/if}
    </MenuItem>
  </Menu>
{/if}

<style>
  .lib-page {
    flex: 1 1 0; min-width: 0; min-height: 0; overflow-y: auto; box-sizing: border-box;
    display: flex; flex-direction: column; gap: var(--sp-7);
    /* Même marge que les autres pages de l'espace Encodage (WindowBody dense : 16 / 24 / 24). */
    padding: var(--sp-6) var(--sp-7) var(--sp-7);
  }
  .lib-head h1 { margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-text); }
  .lib-head p { margin: var(--sp-2) 0 0; max-width: 780px; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  /* Remplit la page ; fenêtre basse : garde une hauteur utile et la page défile, au lieu d'écraser la liste et la fiche. */
  .lib { flex: 1 0 24rem; min-height: 0; display: flex; gap: var(--sp-5); }
  .lib-side, .sheet { background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card); overflow: hidden; }

  /* Bibliothèque (maquette L4-01) : outils en md, lignes à pastille d'icône, pied « Réinitialiser… ». */
  .lib-side { flex: none; width: 380px; min-height: 0; display: flex; flex-direction: column; }
  .lib-tools { flex: none; display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .lib-tools :global(.lib-search) { flex: 1 1 0; }
  .lib-tools :global(.btn.lib-tool) { width: var(--ctl-h-md); padding: 0; min-width: 0; color: var(--color-subtext); }
  .lib-tools :global(.btn.lib-tool--add) { color: var(--color-on-accent); }
  .lib-tools :global(.btn.lib-tool:not(.lib-tool--add):hover) { color: var(--color-text); }
  .lib-list { flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--sp-1); padding: 0 var(--sp-3) var(--sp-4); }
  .lib-group { margin: var(--sp-4) 0 var(--sp-2); padding: 0 var(--sp-3); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .lib-list :global(.btn.lib-row) {
    flex: none; display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-5);
    width: 100%; height: auto; min-height: 52px; padding: var(--sp-3); border: 0; text-align: left; font-weight: 400;
  }
  .lib-list :global(.btn.lib-row--on) { position: relative; background-color: var(--pressed-veil); }
  .lib-list :global(.btn.lib-row--on::before) {
    content: ""; position: absolute; left: 0; top: 12px; bottom: 12px; width: 3px; border-radius: 2px; background: var(--color-accent);
  }
  .lib-ico { flex: none; display: grid; place-items: center; width: var(--ctl-h-md); height: var(--ctl-h-md); border-radius: var(--r-ctl); background: var(--color-layer-2); color: var(--color-subtext); }
  .lib-text { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .lib-name, .lib-line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Résumé technique : jusqu'à deux lignes, pour rester lisible quand les pastilles « Actif » / « Par défaut » prennent
     la place à droite (une seule ligne le coupait dès le deuxième élément). */
  .lib-tech { overflow: hidden; white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
  .lib-name { font-size: var(--fs-body-lg); color: var(--color-text); }
  .lib-tech { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .lib-line { font-size: var(--fs-2xs); color: var(--color-subtext2); font-variant-numeric: tabular-nums; }
  .lib-line--none { color: var(--color-subtext2); }
  .lib-pill { flex: none; padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-full); background: var(--color-layer-2); font-size: var(--fs-xs); color: var(--color-subtext); }
  .lib-pill--on { background: var(--color-accent-fill); color: var(--color-on-accent); font-weight: 600; }
  .lib-mod { flex: none; font-size: var(--fs-xs); color: var(--color-warning); }
  .lib-foot { flex: none; padding: var(--sp-3) var(--sp-4); border-top: 1px solid var(--color-border); }
  .lib-foot :global(.btn.lib-reset) { font-weight: 400; font-size: var(--fs-xs); color: var(--color-subtext); }
  .lib-empty { margin: var(--sp-6) 0; text-align: center; font-size: var(--fs-sm); color: var(--color-subtext); }

  /* Fiche : la tête (nom, badges, actions), puis les onglets de PresetsTab ; seul l'onglet affiché défile. */
  .sheet { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; padding: var(--sp-5); }
  .sheet-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); min-height: var(--ctl-h-lg); padding-bottom: var(--sp-5); }
  .sheet-ico { flex: none; display: grid; place-items: center; width: var(--ctl-h-lg); height: var(--ctl-h-lg); margin-right: var(--sp-3); border-radius: var(--r-card); background: var(--color-layer-2); color: var(--color-subtext); }
  .sheet-id { flex: 1 1 10rem; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  .sheet-title { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-display); font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); }
  .sheet-sub { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .sheet-acts { flex: none; display: flex; align-items: center; gap: var(--sp-3); }
  .sheet-head :global(.btn) { flex: none; gap: var(--sp-2); }
  .sheet-head :global(.btn.sheet-more) { width: var(--ctl-h-md); padding: 0; min-width: 0; }
</style>
