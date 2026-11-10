<!-- ThemePicker.svelte — choix et gestion des thèmes en un seul endroit.
     - aperçu en direct du thème actuel + réglage fin des couleurs ;
     - une seule grille (thèmes par défaut et personnalisés, sombres et clairs) :
       un clic applique le thème, le menu « ⋯ » permet de modifier, dupliquer,
       rétablir ou supprimer n'importe quel thème ;
     - tuile « Nouveau thème », enregistrement du thème actuel, import / export. -->
<script lang="ts">
  import {
    Moon, Plus, Ellipsis, Pencil, Copy, Trash2, Check, X,
    RotateCcw, Save, Download, Upload, Palette,
  } from "@lucide/svelte";
  import { tick } from "svelte";
  import { Button } from "#components/base";
  import { save, open } from "@tauri-apps/plugin-dialog";
  import { writeTextFile, readTextFile } from "@tauri-apps/plugin-fs";
  import { theme, isLight, shiftHex } from "#lib/stores/appearance/theme.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { scrollBehavior } from "#lib/motion";
  import { encoder } from "#lib/stores/encoder.svelte";

  const NEW_ID = "__new__";

  let menuId     = $state<string | null>(null);
  let confirmDel = $state<string | null>(null);

  // Édition (thème existant ou nouveau)
  let editingId     = $state<string | null>(null);
  let editLabel     = $state("");
  let editBg        = $state("#212121"); // style-allow
  let editAccent    = $state("#b8adad"); // style-allow
  let editDark      = $state(true);
  let editWasActive = false;

  let editorEl: HTMLElement | undefined = $state();
  let nameEl:   HTMLInputElement | undefined = $state();

  let saveName = $state("");
  let notice   = $state<{ kind: "ok" | "error"; text: string } | null>(null);
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;

  // Seuls les thèmes du mode courant (clair ou sombre) sont affichés.
  const shown = $derived(appearance.allThemes.filter((t) => t.dark === theme.dark));
  const matches = (t: { bg: string; accent: string; dark: boolean }) =>
    theme.backgroundColor.toLowerCase() === t.bg &&
    theme.accent.toLowerCase() === t.accent &&
    theme.dark === t.dark;
  const activeTheme = $derived(appearance.allThemes.find(matches));
  const editing     = $derived(appearance.allThemes.find((t) => t.id === editingId));

  function flash(kind: "ok" | "error", text: string) {
    notice = { kind, text };
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = null), 4000);
  }

  // ── Application ───────────────────────────────────────────────────────────
  function apply(t: (typeof appearance.allThemes)[number]) {
    menuId = null;
    appearance.applyTheme(t);
  }

  // ── Édition ───────────────────────────────────────────────────────────────
  /** Amène l'éditeur à l'écran (il s'ouvre sous la grille) et place le curseur dans le nom. */
  async function revealEditor() {
    await tick();
    editorEl?.scrollIntoView({ behavior: scrollBehavior(), block: "nearest" });
    nameEl?.focus({ preventScroll: true });
    nameEl?.select();
  }

  function startEdit(t: { id: string; label: string; bg: string; accent: string; dark: boolean }) {
    menuId = null; confirmDel = null;
    editWasActive = matches(t);
    editingId = t.id; editLabel = t.label; editBg = t.bg; editAccent = t.accent; editDark = t.dark;
    void revealEditor();
  }

  function startNew() {
    menuId = null; confirmDel = null;
    editWasActive = false;
    editingId = NEW_ID;
    editLabel = "Mon thème";
    editBg = theme.backgroundColor; editAccent = theme.accent; editDark = theme.dark;
    void revealEditor();
  }

  function commitEdit() {
    if (!editingId || !editLabel.trim()) return;
    if (editingId === NEW_ID) {
      const t = appearance.saveCurrentTheme(editLabel);
      appearance.updateTheme(t.id, { bg: editBg, accent: editAccent, dark: editDark });
      const created = appearance.allThemes.find((x) => x.id === t.id);
      if (created) appearance.applyTheme(created);
      flash("ok", `Thème « ${created?.label ?? t.label} » créé.`);
    } else {
      appearance.updateTheme(editingId, { label: editLabel, bg: editBg, accent: editAccent, dark: editDark });
      const upd = appearance.allThemes.find((x) => x.id === editingId);
      if (upd && editWasActive) appearance.applyTheme(upd);
    }
    editingId = null;
  }

  function saveCurrent() {
    const t = appearance.saveCurrentTheme(saveName || "Mon thème");
    saveName = "";
    flash("ok", `Thème « ${t.label} » enregistré.`);
  }

  function remove(id: string) {
    appearance.deleteTheme(id);
    confirmDel = null; menuId = null;
    if (editingId === id) editingId = null;
  }

  // ── Menu « ⋯ » : fermeture au clic extérieur / Échap ──────────────────────
  function onWindowClick(e: MouseEvent) {
    if (!menuId) return;
    // composedPath() est figé au moment du clic : fiable même si le bouton cliqué
    // a déjà été retiré du DOM par le re-rendu (ex. passage à « Supprimer ? »).
    const inside = e.composedPath().some((n) => n instanceof Element && n.hasAttribute("data-menu-root"));
    if (!inside) { menuId = null; confirmDel = null; }
  }
  function onWindowKey(e: KeyboardEvent) {
    if (e.key === "Escape" && menuId) { menuId = null; confirmDel = null; }
  }

  // ── Import / export ───────────────────────────────────────────────────────
  async function exportThemes() {
    try {
      const path = await save({
        defaultPath: "rencodex-themes.json",
        filters: [{ name: "Thèmes RencodeX", extensions: ["json"] }],
      });
      if (!path) return;
      await writeTextFile(path, appearance.exportCustomThemes());
      flash("ok", "Thèmes personnalisés exportés.");
    } catch (e) {
      flash("error", `Export impossible : ${e}`);
      encoder.log(`Erreur export thèmes : ${e}`, "error");
    }
  }

  async function importThemes() {
    try {
      const path = await open({ multiple: false, filters: [{ name: "Thèmes RencodeX", extensions: ["json"] }] });
      if (!path || Array.isArray(path)) return;
      const { added, skipped } = appearance.importCustomThemes(await readTextFile(path));
      flash("ok", `${added} thème${added > 1 ? "s" : ""} importé${added > 1 ? "s" : ""}${skipped ? ` (${skipped} ignoré${skipped > 1 ? "s" : ""})` : ""}.`);
    } catch (e) {
      flash("error", e instanceof Error ? e.message : `Import impossible : ${e}`);
    }
  }
</script>

<svelte:window onclick={onWindowClick} onkeydown={onWindowKey} />

<!-- Mini-fenêtre d'aperçu : fond, barre latérale, texte et bouton d'accent -->
{#snippet mini(bg: string, accent: string)}
  {@const light = isLight(bg)}
  {@const fg    = light ? "#1a1a1a" : "#e0e0e0" /* style-allow */}
  <span class="mini" style="background: {bg}; border-color: {shiftHex(bg, light ? -0.13 : 0.1)};">
    <span class="mini-side" style="background: {shiftHex(bg, light ? -0.05 : 0.05)};"></span>
    <span class="mini-body">
      <span class="mini-line" style="background: {fg};"></span>
      <span class="mini-line mini-line--s" style="background: {fg};"></span>
      <span class="mini-pill" style="background: {accent};"></span>
    </span>
  </span>
{/snippet}

<div class="tp">
  <!-- Thème actuel : aperçu + réglage fin -->
  <div class="current">
    <div class="current-prev">{@render mini(theme.backgroundColor, theme.effectiveAccent)}</div>
    <div class="current-info">
      <div class="current-title">
        <span class="current-label">Thème actuel</span>
        <span class="current-name">{activeTheme?.label ?? "Personnalisé"}</span>
        {#if !activeTheme}<span class="badge badge--warn">non enregistré</span>{/if}
      </div>

      <div class="pick-row">
        <div class="pick">
          <span class="pick-label"><Palette class="ico-sm" /> Fond</span>
          <div class="pick-ctl">
            <label class="swatch" style="background: {theme.backgroundColor};" title="Choisir la couleur de fond">
              <input type="color" value={theme.backgroundColor} aria-label="Couleur de fond"
                oninput={(e) => theme.setBackground((e.currentTarget as HTMLInputElement).value)} />
            </label>
            <input class="hex" type="text" maxlength="7" value={theme.backgroundColor} aria-label="Code hexadécimal du fond"
              onchange={(e) => theme.setBackground((e.currentTarget as HTMLInputElement).value.trim())} />
          </div>
        </div>
        <div class="pick">
          <span class="pick-label"><Palette class="ico-sm" /> Couleur primaire</span>
          <div class="pick-ctl">
            <label class="swatch" class:swatch--off={appearance.systemAccent} style="background: {theme.effectiveAccent};" title="Choisir la couleur primaire">
              <input type="color" value={theme.effectiveAccent} aria-label="Couleur primaire" disabled={appearance.systemAccent}
                oninput={(e) => theme.setAccent((e.currentTarget as HTMLInputElement).value)} />
            </label>
            <input class="hex" type="text" maxlength="7" value={theme.effectiveAccent} aria-label="Code hexadécimal de la couleur primaire"
              disabled={appearance.systemAccent}
              onchange={(e) => theme.setAccent((e.currentTarget as HTMLInputElement).value.trim())} />
          </div>
        </div>
      </div>

      <!-- Accent « couleur de Windows » : désactivé par défaut ; l'accent du thème reste enregistré et revient dès qu'on décoche. -->
      <label class="sys-accent">
        <input type="checkbox" checked={appearance.systemAccent}
          onchange={(e) => appearance.setSystemAccent((e.currentTarget as HTMLInputElement).checked)} />
        <span>Utiliser la couleur d'accent de Windows</span>
      </label>
      {#if appearance.systemAccent}
        <p class="sys-hint" class:sys-hint--warn={appearance.systemAccentState === "unavailable"} role="status">
          {#if appearance.systemAccentState === "unavailable"}
            Couleur de Windows indisponible : l'accent du thème est conservé.
          {:else}
            Suit Paramètres Windows › Personnalisation › Couleurs (relue au retour sur la fenêtre). La couleur primaire du thème est conservée mais inactive.
          {/if}
        </p>
      {/if}

      {#if !activeTheme}
        <div class="save-row">
          <input class="name-input" bind:value={saveName} maxlength="40" placeholder="Nom pour enregistrer ces couleurs"
            aria-label="Nom du thème à enregistrer"
            onkeydown={(e) => { if (e.key === "Enter") saveCurrent(); }} />
          <Button size="sm" variant="primary" onclick={saveCurrent}><Save class="ico" /> Enregistrer</Button>
        </div>
      {/if}
    </div>
  </div>

  <!-- Barre d'outils : filtre + import / export / restauration -->
  <div class="toolbar">
    <div class="tools">
      <Button size="sm" variant="secondary" onclick={importThemes}><Upload class="ico" /> Importer</Button>
      <Button size="sm" variant="secondary" onclick={exportThemes} disabled={appearance.customThemes.length === 0}
        title="Exporte vos thèmes personnalisés"><Download class="ico" /> Exporter</Button>
      {#if appearance.builtinChanges > 0}
        <Button size="sm" variant="secondary" onclick={() => appearance.restoreBuiltinThemes()}
          title="Remet les thèmes par défaut modifiés ou supprimés">
          <RotateCcw class="ico" /> Restaurer ({appearance.builtinChanges})
        </Button>
      {/if}
    </div>
  </div>
  {#if notice}<p class="notice notice--{notice.kind}" role="status">{notice.text}</p>{/if}

  <!-- Grille unique -->
  <div class="grid">
    {#each shown as t (t.id)}
      {@const on = matches(t)}
      <div class="card" class:card--on={on} class:card--editing={editingId === t.id} class:card--menu={menuId === t.id}>
        <button type="button" class="card-main" onclick={() => apply(t)} aria-pressed={on} title="Appliquer « {t.label} »">
          {@render mini(t.bg, t.accent)}
          <span class="card-foot">
            <span class="card-name">{t.label}</span>
            <span class="card-mode" aria-label={t.dark ? "sombre" : "clair"}>
              <Moon class="ico-sm" />
            </span>
          </span>
          {#if !t.builtin}<span class="card-tag">perso</span>
          {:else if t.modified}<span class="card-tag">modifié</span>{/if}
        </button>

        {#if on}<span class="card-check" aria-hidden="true"><Check class="ico-sm" /></span>{/if}

        <span class="menu-root" data-menu-root>
          <button type="button" class="card-more" aria-label="Options de {t.label}" aria-haspopup="menu"
            aria-expanded={menuId === t.id}
            onclick={() => { confirmDel = null; menuId = menuId === t.id ? null : t.id; }}>
            <Ellipsis class="ico-sm" />
          </button>
          {#if menuId === t.id}
            <div class="menu" role="menu">
              {#if confirmDel === t.id}
                <span class="menu-confirm">Supprimer « {t.label} » ?</span>
                <button type="button" role="menuitem" class="menu-item menu-item--danger" onclick={() => remove(t.id)}><Check class="ico-sm" /> Oui, supprimer</button>
                <button type="button" role="menuitem" class="menu-item" onclick={() => (confirmDel = null)}><X class="ico-sm" /> Annuler</button>
              {:else}
                <button type="button" role="menuitem" class="menu-item" onclick={() => startEdit(t)}><Pencil class="ico-sm" /> Modifier</button>
                <button type="button" role="menuitem" class="menu-item" onclick={() => { appearance.duplicateTheme(t.id); menuId = null; }}><Copy class="ico-sm" /> Dupliquer</button>
                {#if t.builtin && t.modified}
                  <button type="button" role="menuitem" class="menu-item" onclick={() => { appearance.restoreTheme(t.id); menuId = null; if (editingId === t.id) editingId = null; }}><RotateCcw class="ico-sm" /> Rétablir l'original</button>
                {/if}
                <button type="button" role="menuitem" class="menu-item menu-item--danger" onclick={() => (confirmDel = t.id)}><Trash2 class="ico-sm" /> Supprimer</button>
              {/if}
            </div>
          {/if}
        </span>
      </div>
    {/each}

    <button type="button" class="card card--new" onclick={startNew} title="Créer un thème à partir des couleurs actuelles">
      <Plus size={18} />
      <span>Nouveau thème</span>
    </button>
  </div>

  {#if shown.length === 0}
    <p class="empty">Aucun thème {theme.dark ? "sombre" : "clair"} dans la liste.</p>
  {/if}

  <!-- Éditeur (thème existant ou nouveau) avec aperçu en direct -->
  {#if editingId && (editingId === NEW_ID || editing)}
    <div class="editor" bind:this={editorEl}>
      <div class="editor-prev">{@render mini(editBg, editAccent)}</div>
      <div class="editor-form">
        <span class="editor-title">{editingId === NEW_ID ? "Nouveau thème" : `Modifier « ${editing?.label} »`}</span>
        <input class="name-input" bind:this={nameEl} bind:value={editLabel} maxlength="40" aria-label="Nom du thème"
          onkeydown={(e) => { if (e.key === "Enter") commitEdit(); else if (e.key === "Escape") editingId = null; }} />
        <div class="pick-row">
          <div class="pick">
            <span class="pick-label">Fond</span>
            <div class="pick-ctl">
              <label class="swatch" style="background: {editBg};">
                <input type="color" value={editBg} aria-label="Couleur de fond"
                  oninput={(e) => (editBg = (e.currentTarget as HTMLInputElement).value)} />
              </label>
              <span class="hex-static">{editBg}</span>
            </div>
          </div>
          <div class="pick">
            <span class="pick-label">Couleur primaire</span>
            <div class="pick-ctl">
              <label class="swatch" style="background: {editAccent};">
                <input type="color" value={editAccent} aria-label="Couleur primaire"
                  oninput={(e) => (editAccent = (e.currentTarget as HTMLInputElement).value)} />
              </label>
              <span class="hex-static">{editAccent}</span>
            </div>
          </div>
        </div>
        <div class="editor-actions">
          <Button size="sm" variant="primary" onclick={commitEdit} disabled={!editLabel.trim()}><Check class="ico" /> Valider</Button>
          <Button size="sm" variant="secondary" onclick={() => (editingId = null)}><X class="ico" /> Annuler</Button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .tp { display: flex; flex-direction: column; gap: 14px; }

  /* ── Aperçu miniature ── */
  .mini {
    display: flex; width: 100%; aspect-ratio: 16 / 10; overflow: hidden;
    border: 1px solid; border-radius: var(--radius-sm);
  }
  .mini-side { width: 22%; flex-shrink: 0; }
  .mini-body { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 8%; padding: 0 10%; }
  .mini-line { display: block; height: 7%; min-height: 2px; width: 80%; border-radius: 2px; opacity: 0.55; }
  .mini-line--s { width: 55%; opacity: 0.3; }
  .mini-pill { display: block; height: 14%; min-height: 4px; width: 38%; margin-top: 4%; border-radius: var(--r-ctl); }

  /* ── Thème actuel ── */
  .current {
    display: flex; gap: 16px; align-items: flex-start; padding: 12px;
    background: var(--color-layer-2); border: 1px solid var(--color-border); border-radius: var(--radius-md);
  }
  .current-prev { width: 150px; flex-shrink: 0; }
  .current-info { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
  .current-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
  .current-label { font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); color: var(--color-subtext); }
  .current-name { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); }
  .badge {
    padding: 1px 6px; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs);
    border: 1px solid var(--color-border); border-radius: var(--r-ctl); color: var(--color-subtext);
  }
  .badge--warn { color: var(--color-warning); border-color: color-mix(in srgb, var(--color-warning) 45%, transparent); }
  @media (max-width: 560px) { .current { flex-direction: column; } .current-prev { width: 100%; max-width: 220px; } }

  .pick-row { display: flex; flex-wrap: wrap; gap: 16px; }
  .pick { display: flex; flex-direction: column; gap: 5px; }
  .pick-label { display: inline-flex; align-items: center; gap: 4px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); color: var(--color-subtext); }
  .pick-ctl { display: flex; align-items: center; gap: 8px; }
  .swatch {
    position: relative; width: 28px; height: 28px; flex-shrink: 0; overflow: hidden;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm);
    transition: border-color calc(0.12s * var(--motion-scale, 1)), transform calc(0.12s * var(--motion-scale, 1));
  }
  .swatch:hover { border-color: var(--color-border2); transform: scale(1.05); }
  .swatch input { position: absolute; inset: -4px; width: calc(100% + 8px); height: calc(100% + 8px); opacity: 0; border: none; padding: 0; }
  .hex, .name-input {
    min-width: 0; padding: 6px 8px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs);
    color: var(--color-text); background: var(--color-surface);
    border: 1px solid var(--color-border); border-radius: var(--radius-sm);
    transition: border-color calc(0.12s * var(--motion-scale, 1));
  }
  .hex { width: 84px; text-align: center; }
  .hex:focus, .name-input:focus { border-color: var(--color-accent); }
  .hex:disabled { opacity: 0.55; }
  .swatch--off { opacity: 0.55; pointer-events: none; }
  .sys-accent { display: inline-flex; align-items: center; gap: 8px; width: fit-content; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); color: var(--color-text); }
  .sys-accent input { margin: 0; accent-color: var(--color-accent); }
  .sys-hint { margin: 0; font-family: var(--font-ui), sans-serif; font-size: var(--fs-2xs); color: var(--color-subtext); }
  .sys-hint--warn { color: var(--color-warning); }
  .hex-static { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); }

  .save-row { display: flex; gap: 8px; }
  .save-row .name-input { flex: 1 1 0; }

  /* ── Barre d'outils ── */
  .toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 10px; }
  .tools { display: flex; flex-wrap: wrap; gap: 6px; }
  .seg { display: flex; flex-wrap: wrap; gap: 6px; }
  .seg-btn {
    display: inline-flex; align-items: center; gap: 5px; padding: 6px 10px;
    font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); color: var(--color-subtext);
    background: var(--color-surface); border: 1px solid var(--color-border);
    border-radius: var(--radius-sm); transition: border-color calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn:hover { border-color: var(--color-accent); color: var(--color-text); }
  .seg-btn--on { color: var(--color-text); border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 12%, var(--color-surface)); }
  .notice { margin: 0; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); }
  .notice--ok { color: var(--color-success); }
  .notice--error { color: var(--color-danger); }

  /* ── Grille de thèmes ── */
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(124px, 1fr)); gap: 10px; }
  .card {
    position: relative; display: flex; flex-direction: column;
    background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-md);
    transition: border-color calc(0.12s * var(--motion-scale, 1)), transform calc(0.1s * var(--motion-scale, 1));
  }
  .card:hover { border-color: var(--color-subtext2); transform: translateY(-1px); }
  /* La carte dont le menu est ouvert (ou survolée) passe au-dessus des suivantes,
     sinon les cartes de la ligne du dessous recouvrent le menu et captent les clics. */
  .card:hover, .card:focus-within { z-index: 5; }
  .card--menu { z-index: 30; transform: none; }
  .card--on { border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 8%, var(--color-surface)); }
  .card--editing { border-style: dashed; }
  .card-main {
    display: flex; flex-direction: column; gap: 6px; padding: 8px; text-align: left;
    background: transparent; border: none; border-radius: inherit; color: var(--color-text);
  }
  .card-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-width: 0; }
  .card-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); }
  .card--on .card-name { color: var(--color-accent); }
  .card-mode { display: inline-flex; flex-shrink: 0; color: var(--color-subtext2); }
  .card-tag {
    position: absolute; left: 12px; top: 12px; padding: 0 5px;
    font-family: var(--font-ui), sans-serif; font-size: var(--fs-2xs); line-height: 14px;
    color: var(--color-text); background: color-mix(in srgb, var(--color-surface) 80%, transparent);
    border: 1px solid var(--color-border); border-radius: var(--r-ctl);
  }
  .card-check {
    position: absolute; right: 12px; bottom: 34px; display: inline-flex; padding: 3px;
    color: var(--color-on-accent); background: var(--color-accent); border-radius: 99px;
  }
  .menu-root { position: absolute; right: 10px; top: 10px; }
  .card-more {
    display: inline-flex; padding: 2px 4px; color: var(--color-subtext);
    background: color-mix(in srgb, var(--color-surface) 85%, transparent);
    border: 1px solid var(--color-border); border-radius: var(--radius-xs);
  }
  .card-more:hover, .card-more[aria-expanded="true"] { color: var(--color-text); border-color: var(--color-accent); }
  .menu {
    position: absolute; right: 0; top: calc(100% + 4px); z-index: 20; min-width: 168px;
    display: flex; flex-direction: column; padding: 4px;
    background: var(--color-layer-2); border: 1px solid var(--color-border2);
    border-radius: var(--radius-sm); box-shadow: var(--sh-popover);
  }
  .menu-item {
    display: flex; align-items: center; gap: 8px; padding: 6px 8px; text-align: left;
    font-size: var(--fs-xs); color: var(--color-text); background: transparent;
    border: none; border-radius: var(--radius-xs);
  }
  .menu-item:hover { background: var(--color-surface); }
  .menu-item--danger { color: var(--color-danger); }
  .menu-confirm { padding: 6px 8px; font-size: var(--fs-xs); color: var(--color-subtext); }

  .card--new {
    align-items: center; justify-content: center; gap: 6px; min-height: 96px; padding: 8px;
    font-size: var(--fs-xs); color: var(--color-subtext); background: transparent;
    border-style: dashed;
  }
  .card--new:hover { color: var(--color-text); border-color: var(--color-accent); }
  .empty { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }

  /* ── Éditeur ── */
  .editor {
    display: flex; gap: 16px; align-items: flex-start; padding: 12px;
    background: var(--color-layer-2); border: 1px solid var(--color-accent); border-radius: var(--radius-md);
  }
  .editor-prev { width: 150px; flex-shrink: 0; }
  .editor-form { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
  .editor-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .editor-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  @media (max-width: 560px) { .editor { flex-direction: column; } .editor-prev { width: 100%; max-width: 220px; } }
</style>