<!-- ThemePicker.svelte — choix et gestion des thèmes en un seul endroit.
     - aperçu en direct du thème actuel + réglage fin des couleurs ;
     - une seule grille (thèmes par défaut et personnalisés, sombres et clairs) :
       un clic applique le thème, le menu « ⋯ » permet de modifier, dupliquer,
       rétablir ou supprimer n'importe quel thème ;
     - « Nouveau thème », enregistrement du thème actuel, import / export ;
     - mode, accent de Windows et couleurs d'état. -->
<script lang="ts">
  import {
    Moon, Sun, Ellipsis, Pencil, Copy, Trash2, Check, X,
    RotateCcw,
  } from "@lucide/svelte";
  import { tick } from "svelte";
  import { Button, Menu, MenuItem, Segmented, Switch } from "#components/base";
  import { save, open } from "@tauri-apps/plugin-dialog";
  import { writeTextFile, readTextFile } from "@tauri-apps/plugin-fs";
  import { THEME_MODES, theme, isLight, shiftHex, lightPairFor } from "#lib/stores/appearance/theme.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { scrollBehavior } from "#lib/motion";
  import { encoder } from "#lib/stores/encoder.svelte";

  import ServiceGrid from "./service/ServiceGrid.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";
  import ServiceRow from "./service/ServiceRow.svelte";

  const STATUS = [
    { key: "success", label: "Succès" },
    { key: "warning", label: "Avertissement" },
    { key: "danger",  label: "Erreur" },
  ] as const;
  /** Accent de Windows demandé mais illisible. */
  const sysLost = $derived(appearance.systemAccent && appearance.systemAccentState === "unavailable");

  const NEW_ID = "__new__";

  /** Aperçu d'un thème (identifié par son couple sombre) dans le mode affiché : sa version claire en mode clair. */
  function inMode(bg: string, accent: string): [string, string] {
    if (!theme.lightActive) return [bg, accent];
    const p = lightPairFor(bg, accent);
    return [p.bg, p.fill ?? p.accent];
  }

  let menuId     = $state<string | null>(null);
  /** Ancre du menu « ⋯ » ouvert (coin bas-droit du bouton) : le menu de base s'y aligne par la droite. */
  let menuAt     = $state<{ x: number; y: number } | null>(null);

  function toggleMenu(e: MouseEvent, id: string) {
    confirmDel = null;
    if (menuId === id) { menuId = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menuAt = { x: r.right, y: r.bottom + 4 };
    menuId = id;
  }
  function closeMenu() { menuId = null; confirmDel = null; }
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

  // Menu « ⋯ » : fermeture au clic extérieur, à Échap et au défilement assurée par <Menu> (base).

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

{#snippet miniInMode(bg: string, accent: string)}
  {@const m = inMode(bg, accent)}
  {@render mini(m[0], m[1])}
{/snippet}

<ServiceGrid cols="aside">
  <ServicePanel title="Couleurs">
    {#snippet actions()}<span class={["now", !activeTheme && "now--warn"]}>{activeTheme?.label ?? "Non enregistrées"}</span>{/snippet}
    <div class="current-prev">{@render miniInMode(theme.backgroundColor, theme.effectiveAccent)}</div>
    <ServiceRow label="Mode" detail="« Système » suit Windows" wrap>
      <Segmented label="Mode d'affichage" options={THEME_MODES} value={theme.mode} onchange={(m) => theme.setMode(m)} />
    </ServiceRow>
    <ServiceRow label="Fond">
      <span class="pick-ctl">
        <label class="swatch" style="background: {theme.backgroundColor};" title="Choisir la couleur de fond">
          <input type="color" value={theme.backgroundColor} aria-label="Couleur de fond" oninput={(e) => theme.setBackground((e.currentTarget as HTMLInputElement).value)} />
        </label>
        <input class="hex" type="text" maxlength="7" value={theme.backgroundColor} aria-label="Code hexadécimal du fond"
          onchange={(e) => theme.setBackground((e.currentTarget as HTMLInputElement).value.trim())} />
      </span>
    </ServiceRow>
    <ServiceRow label="Couleur primaire">
      <span class="pick-ctl">
        <label class="swatch" class:swatch--off={appearance.systemAccent} style="background: {theme.effectiveAccent};" title="Choisir la couleur primaire">
          <input type="color" value={theme.effectiveAccent} aria-label="Couleur primaire" disabled={appearance.systemAccent}
            oninput={(e) => theme.setAccent((e.currentTarget as HTMLInputElement).value)} />
        </label>
        <input class="hex" type="text" maxlength="7" value={theme.effectiveAccent} aria-label="Code hexadécimal de la couleur primaire" disabled={appearance.systemAccent}
          onchange={(e) => theme.setAccent((e.currentTarget as HTMLInputElement).value.trim())} />
      </span>
    </ServiceRow>
    <!-- Accent « couleur de Windows » : l'accent du thème reste enregistré et revient dès qu'on coupe l'interrupteur. -->
    <ServiceRow label="Couleur d'accent de Windows" wrap tone={sysLost ? "warn" : undefined}
      detail={sysLost ? "Couleur indisponible : celle du thème est conservée" : "Remplace la couleur primaire, sans l'effacer"}>
      <Switch label="Utiliser la couleur d'accent de Windows" checked={appearance.systemAccent} onchange={(v) => appearance.setSystemAccent(v)} />
    </ServiceRow>
    <ServiceRow label="Couleurs d'état" detail="Succès, avertissement, erreur" wrap>
      <Button variant="ghost" size="sm" disabled={!Object.keys(appearance.status).length} onclick={() => appearance.clearStatus()} title="Rétablir les couleurs d'état" aria-label="Rétablir les couleurs d'état"><RotateCcw class="ico" aria-hidden="true" /></Button>
      <span class="pick-ctl">
        {#each STATUS as st (st.key)}
          {@const color = appearance.statusColor(st.key)}
          <label class="swatch" style="background: {color};" title={st.label}>
            <input type="color" value={color} aria-label="Couleur : {st.label}" oninput={(e) => appearance.setStatus(st.key, (e.currentTarget as HTMLInputElement).value)} />
          </label>
        {/each}
      </span>
    </ServiceRow>
    {#if !activeTheme}
      <div class="save-row">
        <input class="name-input" bind:value={saveName} maxlength="40" placeholder="Nom pour enregistrer ces couleurs" aria-label="Nom du thème à enregistrer"
          onkeydown={(e) => { if (e.key === "Enter") saveCurrent(); }} />
        <Button variant="primary" onclick={saveCurrent}>Enregistrer</Button>
      </div>
    {/if}
  </ServicePanel>

  <ServicePanel title="Thèmes" note="Un clic applique le thème. « ⋯ » permet de le modifier, le dupliquer ou le supprimer.">
    {#snippet actions()}
      <Button variant="primary" onclick={startNew} title="Créer un thème à partir des couleurs actuelles">Nouveau thème</Button>
      <Button variant="secondary" onclick={importThemes}>Importer…</Button>
      <Button variant="secondary" onclick={exportThemes} disabled={appearance.customThemes.length === 0} title="Exporte vos thèmes personnalisés">Exporter…</Button>
      <Button variant="secondary" disabled={!appearance.builtinChanges} onclick={() => appearance.restoreBuiltinThemes()}
        title="Remet les thèmes par défaut modifiés ou supprimés">Restaurer{appearance.builtinChanges ? ` (${appearance.builtinChanges})` : ""}</Button>
    {/snippet}
    <p class={["notice", notice && `notice--${notice.kind}`]} role="status">{notice?.text ?? ""}</p>
    <div class="grid">
      {#each shown as t (t.id)}
        {@const on = matches(t)}
        <div class="card" class:card--on={on} class:card--editing={editingId === t.id} class:card--menu={menuId === t.id}>
          <Button variant="ghost" class="card-main" onclick={() => apply(t)} aria-pressed={on} title="Appliquer « {t.label} »">
            {@render miniInMode(t.bg, t.accent)}
            <span class="card-foot">
              <span class="card-name">{t.label}</span>
              <span class="card-mode" aria-label={theme.lightActive ? "version claire" : "version sombre"}>
                {#if theme.lightActive}<Sun class="ico-sm" />{:else}<Moon class="ico-sm" />{/if}
              </span>
            </span>
            {#if !t.builtin}<span class="card-tag">perso</span>
            {:else if t.modified}<span class="card-tag">modifié</span>{/if}
          </Button>

          {#if on}<span class="card-check" aria-hidden="true"><Check class="ico-sm" /></span>{/if}

          <span class="menu-root">
            <Button variant="ghost" size="sm" class="card-more" aria-label="Options de {t.label}" aria-haspopup="menu"
              aria-expanded={menuId === t.id}
              onclick={(e) => toggleMenu(e, t.id)}>
              <Ellipsis class="ico" aria-hidden="true" />
            </Button>
            {#if menuId === t.id && menuAt}
              <Menu x={menuAt.x} y={menuAt.y} alignEnd anchor="element" label="Options de {t.label}" onclose={closeMenu}>
                {#if confirmDel === t.id}
                  <MenuItem readonly>Supprimer « {t.label} » ?</MenuItem>
                  <MenuItem danger onclick={() => remove(t.id)}><Check class="ico-sm" aria-hidden="true" /> Oui, supprimer</MenuItem>
                  <MenuItem onclick={() => (confirmDel = null)}><X class="ico-sm" aria-hidden="true" /> Annuler</MenuItem>
                {:else}
                  <MenuItem onclick={() => startEdit(t)}><Pencil class="ico-sm" aria-hidden="true" /> Modifier</MenuItem>
                  <MenuItem onclick={() => { appearance.duplicateTheme(t.id); menuId = null; }}><Copy class="ico-sm" aria-hidden="true" /> Dupliquer</MenuItem>
                  {#if t.builtin && t.modified}
                    <MenuItem onclick={() => { appearance.restoreTheme(t.id); menuId = null; if (editingId === t.id) editingId = null; }}><RotateCcw class="ico-sm" aria-hidden="true" /> Rétablir l'original</MenuItem>
                  {/if}
                  <MenuItem danger onclick={() => (confirmDel = t.id)}><Trash2 class="ico-sm" aria-hidden="true" /> Supprimer</MenuItem>
                {/if}
              </Menu>
            {/if}
          </span>
        </div>
      {/each}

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
    </ServicePanel>
</ServiceGrid>

<style>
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

  .now { font-size: var(--fs-sm); color: var(--color-subtext); }
  .now--warn { color: var(--color-warning); }
  .current-prev { margin-bottom: var(--sp-5); }
  .current-prev .mini { aspect-ratio: 5 / 1; min-height: calc(var(--ctl-h-lg) * 2); }

  .pick-row { display: flex; flex-wrap: wrap; gap: 16px; }
  .pick { display: flex; flex-direction: column; gap: 5px; }
  .pick-label { display: inline-flex; align-items: center; gap: 4px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); color: var(--color-subtext); }
  .pick-ctl { display: flex; align-items: center; gap: 8px; }
  .swatch {
    position: relative; width: 28px; height: 28px; flex-shrink: 0; overflow: hidden;
    /* Contour de contrôle (≥ 3:1) : une pastille proche du fond (fond sombre sur couche sombre) reste visible. */
    border: 1px solid var(--color-control-stroke); border-radius: var(--radius-sm);
    transition: border-color calc(0.12s * var(--motion-scale, 1)), transform calc(0.12s * var(--motion-scale, 1));
  }
  .swatch:hover { border-color: var(--color-border2); transform: scale(1.05); }
  .swatch input { position: absolute; inset: -4px; width: calc(100% + 8px); height: calc(100% + 8px); opacity: 0; border: none; padding: 0; }
  .hex, .name-input {
    min-width: 0; padding: 6px 8px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs);
    color: var(--color-text); background: var(--color-layer-0);
    border: 1px solid var(--color-border); border-radius: var(--radius-sm);
    transition: border-color calc(0.12s * var(--motion-scale, 1));
  }
  .hex { width: 84px; text-align: center; }
  .hex:focus, .name-input:focus { border-color: var(--color-accent); }
  .hex:disabled { opacity: 0.55; }
  .swatch--off { opacity: 0.55; pointer-events: none; }
  .hex-static { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); }

  .save-row { display: flex; gap: var(--sp-4); padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  .save-row .name-input { flex: 1 1 0; }

  .notice { min-height: 1.42em; margin: var(--sp-2) 0; line-height: 1.42; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); }
  .notice--ok { color: var(--color-success); }
  .notice--error { color: var(--color-danger); }

  /* ── Grille de thèmes ── */
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--ctl-h-lg) * 3), 1fr)); gap: var(--sp-5); }
  .card {
    position: relative; display: flex; flex-direction: column;
    background: var(--color-layer-0); border: 1px solid var(--color-border); border-radius: var(--radius-md);
  }
  /* Ni soulèvement ni changement de bordure au survol : le voile du bouton suffit. */
  /* La carte dont le menu est ouvert (ou survolée) passe au-dessus des suivantes,
     sinon les cartes de la ligne du dessous recouvrent le menu et captent les clics. */
  .card:hover, .card:focus-within { z-index: 5; }
  .card--menu { z-index: 30; }
  /* Thème appliqué : contour d'accent (la sélection), sans teinte de fond. En cours de modification : contour plein clair. */
  .card--on { border-color: var(--color-accent); }
  .card--editing { border-color: var(--color-text); }
  .card :global(.btn.card-main) {
    flex-direction: column; align-items: stretch; justify-content: flex-start; gap: var(--sp-3);
    min-height: 0; padding: var(--sp-4); border: 0; border-radius: inherit;
    font-weight: 400; text-align: left; color: var(--color-text);
  }
  .card-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-width: 0; }
  .card-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); }
  .card--on .card-name { color: var(--color-accent); }
  .card-mode { display: inline-flex; flex-shrink: 0; color: var(--color-subtext2); }
  .card-tag {
    position: absolute; left: 12px; top: 12px; padding: 0 5px;
    font-family: var(--font-ui), sans-serif; font-size: var(--fs-2xs); line-height: 14px;
    color: var(--color-text); background: var(--color-layer-3);
    border: 1px solid var(--color-border); border-radius: var(--r-ctl);
  }
  .card-check {
    position: absolute; right: 12px; bottom: 34px; display: inline-flex; padding: 3px;
    color: var(--color-on-accent); background: var(--color-accent-fill); border-radius: 99px;
  }
  .menu-root { position: absolute; right: 10px; top: 10px; }
  /* Bouton « ⋯ » posé sur l'aperçu : fond de couche pour rester lisible sur n'importe quelle couleur. */
  .menu-root :global(.btn.card-more) {
    width: var(--ctl-h-sm); min-height: var(--ctl-h-sm); height: var(--ctl-h-sm); padding: 0;
    color: var(--color-subtext); background-color: var(--color-layer-3); border-color: var(--color-border);
  }
  .menu-root :global(.btn.card-more:hover), .menu-root :global(.btn.card-more[aria-expanded="true"]) { color: var(--color-text); }

  .empty { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }

  /* ── Éditeur ── */
  .editor {
    display: flex; gap: var(--sp-6); align-items: flex-start; margin-top: var(--sp-6); padding: var(--sp-5);
    background: var(--color-layer-0); border: 1px solid var(--color-accent); border-radius: var(--radius-md);
  }
  .editor-prev { width: 150px; flex-shrink: 0; }
  .editor-form { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
  .editor-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .editor-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  @media (max-width: 560px) { .editor { flex-direction: column; } .editor-prev { width: 100%; max-width: 220px; } }
</style>