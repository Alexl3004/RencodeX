<!-- AppearanceSection.svelte — personnalisation avancée de l'interface :
     zoom, densité, arrondi, barre latérale, polices, couleurs d'état et
     thèmes personnalisés (enregistrer / appliquer / renommer / dupliquer /
     exporter / importer). Rendu à la suite des réglages de InterfaceTab. -->
<script lang="ts">
  import { RotateCcw, Save, Download, Upload, Copy, Pencil, Trash2, Check, X } from "@lucide/svelte";
  import { save, open } from "@tauri-apps/plugin-dialog";
  import { writeTextFile, readTextFile } from "@tauri-apps/plugin-fs";
  import { appearance } from "$lib/stores/appearance.svelte";
  import { theme } from "$lib/stores/theme.svelte";
  import { UI_SCALES, RADIUS_RANGE, SIDEBAR_RANGE, type Density } from "$lib/stores/appearanceModel";
  import { encoder } from "$lib/stores/encoder.svelte";

  const DENSITIES: { id: Density; label: string; hint: string }[] = [
    { id: "compact",     label: "Compact",     hint: "−15 %" },
    { id: "normal",      label: "Normal",      hint: "100 %" },
    { id: "comfortable", label: "Confortable", hint: "+15 %" },
  ];

  const RADIUS_PRESETS = [
    { label: "Carré", v: 0 }, { label: "Net", v: 3 }, { label: "Standard", v: 6 },
    { label: "Arrondi", v: 10 }, { label: "Très arrondi", v: 14 },
  ];

  const STATUS = [
    { key: "success", label: "Succès" },
    { key: "warning", label: "Avertissement" },
    { key: "danger",  label: "Erreur" },
  ] as const;

  // Suggestions de polices courantes ; n'importe quelle police installée est acceptée.
  const UI_FONTS = ["Segoe UI", "Segoe UI Variable Text", "Inter", "Roboto", "Arial", "Verdana", "Tahoma", "Calibri", "Trebuchet MS", "Georgia"];
  const MONO_FONTS = ["Cascadia Mono", "Cascadia Code", "Consolas", "JetBrains Mono", "Fira Code", "Source Code Pro", "Courier New", "Lucida Console"];

  let themeName   = $state("");
  let renamingId  = $state<string | null>(null);
  let renameValue = $state("");
  let confirmDel  = $state<string | null>(null);
  let notice      = $state<{ kind: "ok" | "error"; text: string } | null>(null);
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;

  function flash(kind: "ok" | "error", text: string) {
    notice = { kind, text };
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = null), 4000);
  }

  function saveTheme() {
    const t = appearance.saveCurrentTheme(themeName || "Mon thème");
    themeName = "";
    flash("ok", `Thème « ${t.label} » enregistré.`);
  }

  function startRename(id: string, label: string) { renamingId = id; renameValue = label; }
  function commitRename() {
    if (renamingId && renameValue.trim()) appearance.renameCustomTheme(renamingId, renameValue);
    renamingId = null;
  }

  async function exportThemes() {
    try {
      const path = await save({
        defaultPath: "rencodex-themes.json",
        filters: [{ name: "Thèmes RencodeX", extensions: ["json"] }],
      });
      if (!path) return;
      await writeTextFile(path, appearance.exportCustomThemes());
      flash("ok", "Thèmes exportés.");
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

<div class="ap">
  <h3 class="ap-title">Personnalisation avancée</h3>

  <!-- Taille -->
  <div>
    <span class="ap-label">Taille de l'interface</span>
    <div class="seg" role="group" aria-label="Taille de l'interface">
      {#each UI_SCALES as v}
        <button type="button" class="seg-btn" class:seg-btn--on={appearance.uiScale === v}
          aria-pressed={appearance.uiScale === v} onclick={() => appearance.setUiScale(v)}>{v} %</button>
      {/each}
    </div>
  </div>

  <!-- Densité -->
  <div>
    <span class="ap-label">Densité</span>
    <div class="seg" role="group" aria-label="Densité">
      {#each DENSITIES as d}
        <button type="button" class="seg-btn" class:seg-btn--on={appearance.density === d.id}
          aria-pressed={appearance.density === d.id} onclick={() => appearance.setDensity(d.id)}>
          {d.label} <span class="seg-hint">{d.hint}</span>
        </button>
      {/each}
    </div>
    <p class="ap-hint">Hauteur des onglets de navigation et des lignes de la liste de fichiers.</p>
  </div>

  <!-- Arrondi -->
  <div>
    <span class="ap-label">Arrondi des coins</span>
    <div class="seg" role="group" aria-label="Préréglages d'arrondi">
      {#each RADIUS_PRESETS as p}
        <button type="button" class="seg-btn" class:seg-btn--on={appearance.radius === p.v}
          aria-pressed={appearance.radius === p.v} onclick={() => appearance.setRadius(p.v)}>{p.label}</button>
      {/each}
    </div>
    <div class="slider-row">
      <input type="range" min={RADIUS_RANGE.min} max={RADIUS_RANGE.max} step="1"
        value={appearance.radius} aria-label="Rayon des coins"
        oninput={(e) => appearance.setRadius(+(e.currentTarget as HTMLInputElement).value)} />
      <span class="slider-val">{appearance.radius} px</span>
      <span class="radius-sample" aria-hidden="true"></span>
    </div>
  </div>

  <!-- Barre latérale -->
  <div>
    <span class="ap-label">Barre latérale</span>
    <div class="slider-row">
      <input type="range" min={SIDEBAR_RANGE.min} max={SIDEBAR_RANGE.max} step="10"
        value={appearance.sidebarWidth} aria-label="Largeur de la barre latérale"
        oninput={(e) => appearance.setSidebarWidth(+(e.currentTarget as HTMLInputElement).value)} />
      <span class="slider-val">{appearance.sidebarWidth} px</span>
    </div>
    <label class="check">
      <input type="checkbox" checked={appearance.showNavDesc}
        onchange={(e) => appearance.setShowNavDesc((e.currentTarget as HTMLInputElement).checked)} />
      Afficher la description sous chaque onglet
    </label>
  </div>

  <!-- Polices -->
  <div>
    <span class="ap-label">Polices</span>
    <div class="font-grid">
      <label class="font-field">
        <span>Interface</span>
        <input class="ap-input" list="ap-fonts-ui" placeholder="Par défaut" spellcheck="false"
          value={appearance.fontUi} onchange={(e) => appearance.setFontUi((e.currentTarget as HTMLInputElement).value)} />
      </label>
      <label class="font-field">
        <span>Code / valeurs</span>
        <input class="ap-input" list="ap-fonts-mono" placeholder="Par défaut" spellcheck="false"
          value={appearance.fontMono} onchange={(e) => appearance.setFontMono((e.currentTarget as HTMLInputElement).value)} />
      </label>
      <datalist id="ap-fonts-ui">{#each UI_FONTS as f}<option value={f}></option>{/each}</datalist>
      <datalist id="ap-fonts-mono">{#each MONO_FONTS as f}<option value={f}></option>{/each}</datalist>
    </div>
    <p class="ap-hint">Saisissez le nom d'une police installée sur cet ordinateur. Champ vide = police par défaut.</p>
  </div>

  <!-- Couleurs d'état -->
  <div>
    <span class="ap-label">Couleurs d'état</span>
    <div class="status-row">
      {#each STATUS as st}
        {@const color = appearance.statusColor(st.key)}
        <label class="status-item" title={st.label}>
          <span class="swatch" style="background: {color};">
            <input type="color" value={color} aria-label="Couleur : {st.label}"
              oninput={(e) => appearance.setStatus(st.key, (e.currentTarget as HTMLInputElement).value)} />
          </span>
          <span>{st.label}</span>
        </label>
      {/each}
      {#if Object.keys(appearance.status).length}
        <button type="button" class="ghost" onclick={() => appearance.clearStatus()} title="Rétablir les couleurs d'état">
          <RotateCcw size={12} /> Rétablir
        </button>
      {/if}
    </div>
  </div>

  <!-- Thèmes personnalisés -->
  <div>
    <span class="ap-label">Mes thèmes</span>
    <p class="ap-hint">Enregistre le fond, la couleur primaire, le mode clair/sombre et les couleurs d'état actuels.</p>
    <div class="save-row">
      <input class="ap-input" bind:value={themeName} maxlength="40" placeholder="Nom du thème"
        onkeydown={(e) => { if (e.key === "Enter") saveTheme(); }} aria-label="Nom du thème" />
      <button type="button" class="act" onclick={saveTheme}><Save size={12} /> Enregistrer</button>
    </div>

    {#if appearance.customThemes.length === 0}
      <p class="empty">Aucun thème enregistré.</p>
    {:else}
      <ul class="themes">
        {#each appearance.customThemes as t (t.id)}
          {@const active = theme.backgroundColor.toLowerCase() === t.bg && theme.accent.toLowerCase() === t.accent && theme.dark === t.dark}
          <li class="theme-item" class:theme-item--on={active}>
            <button type="button" class="theme-main" onclick={() => appearance.applyCustomTheme(t)}
              aria-pressed={active} title="Appliquer « {t.label} »">
              <span class="theme-prev">
                <span style="background: {t.bg};"></span><span style="background: {t.accent};"></span>
              </span>
              {#if renamingId === t.id}
                <!-- svelte-ignore a11y_autofocus -->
                <input class="ap-input rename" bind:value={renameValue} maxlength="40" autofocus
                  onclick={(e) => e.stopPropagation()}
                  onkeydown={(e) => { e.stopPropagation(); if (e.key === "Enter") commitRename(); else if (e.key === "Escape") renamingId = null; }} />
              {:else}
                <span class="theme-name">{t.label}</span>
                <span class="theme-mode">{t.dark ? "sombre" : "clair"}</span>
              {/if}
            </button>
            <span class="theme-actions">
              {#if renamingId === t.id}
                <button type="button" class="icon" aria-label="Valider" onclick={commitRename}><Check size={12} /></button>
                <button type="button" class="icon" aria-label="Annuler" onclick={() => (renamingId = null)}><X size={12} /></button>
              {:else if confirmDel === t.id}
                <span class="confirm">Supprimer ?</span>
                <button type="button" class="icon icon--danger" aria-label="Oui, supprimer"
                  onclick={() => { appearance.deleteCustomTheme(t.id); confirmDel = null; }}><Check size={12} /></button>
                <button type="button" class="icon" aria-label="Non" onclick={() => (confirmDel = null)}><X size={12} /></button>
              {:else}
                <button type="button" class="icon" title="Renommer" aria-label="Renommer {t.label}" onclick={() => startRename(t.id, t.label)}><Pencil size={12} /></button>
                <button type="button" class="icon" title="Dupliquer" aria-label="Dupliquer {t.label}" onclick={() => appearance.duplicateCustomTheme(t.id)}><Copy size={12} /></button>
                <button type="button" class="icon" title="Supprimer" aria-label="Supprimer {t.label}" onclick={() => (confirmDel = t.id)}><Trash2 size={12} /></button>
              {/if}
            </span>
          </li>
        {/each}
      </ul>
    {/if}

    <div class="io-row">
      <button type="button" class="act" onclick={importThemes}><Upload size={12} /> Importer</button>
      <button type="button" class="act" onclick={exportThemes} disabled={appearance.customThemes.length === 0}>
        <Download size={12} /> Exporter
      </button>
      {#if notice}<span class="notice notice--{notice.kind}" role="status">{notice.text}</span>{/if}
    </div>
  </div>

  <button type="button" class="act act--wide" onclick={() => { appearance.reset(); }}>
    <RotateCcw size={12} /> Réinitialiser l'apparence (taille, densité, arrondi, polices…)
  </button>
</div>

<style>
  .ap { display: flex; flex-direction: column; gap: 20px; padding-top: 20px; border-top: 1px solid var(--color-border); }
  .ap-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--color-text); }
  .ap-label { display: block; margin-bottom: 6px; font-family: var(--font-mono), monospace; font-size: 10px; color: var(--color-subtext); }
  .ap-hint  { margin: 6px 0 0; font-family: var(--font-mono), monospace; font-size: 10px; line-height: 1.5; color: var(--color-subtext); opacity: 0.8; }

  .seg { display: flex; flex-wrap: wrap; gap: 6px; }
  .seg-btn {
    padding: 6px 10px; font-family: var(--font-mono), monospace; font-size: 10px;
    color: var(--color-subtext); background: var(--color-surface);
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
    transition: border-color 0.12s, color 0.12s, background 0.12s;
  }
  .seg-btn:hover { border-color: var(--color-accent); color: var(--color-text); }
  .seg-btn--on { color: var(--color-text); border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 12%, var(--color-surface)); }
  .seg-hint { margin-left: 4px; opacity: 0.6; }

  .slider-row { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
  .slider-row input[type="range"] { flex: 1 1 0; min-width: 0; accent-color: var(--color-accent); }
  .slider-val { min-width: 44px; font-family: var(--font-mono), monospace; font-size: 10px; color: var(--color-subtext); text-align: right; }
  .radius-sample { width: 28px; height: 28px; flex-shrink: 0; background: var(--color-accent); border-radius: var(--radius-md); opacity: 0.85; }

  .check { display: inline-flex; align-items: center; gap: 8px; margin-top: 10px; font-size: 11px; color: var(--color-subtext); cursor: pointer; }
  .check input { accent-color: var(--color-accent); }

  .ap-input {
    min-width: 0; padding: 6px 8px; font-family: var(--font-mono), monospace; font-size: 11px;
    color: var(--color-text); background: var(--color-surface);
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); outline: none;
    transition: border-color 0.12s;
  }
  .ap-input:focus { border-color: var(--color-accent); }

  .font-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .font-field { display: flex; flex-direction: column; gap: 4px; font-size: 10px; color: var(--color-subtext); }
  @media (max-width: 560px) { .font-grid { grid-template-columns: minmax(0, 1fr); } }

  .status-row { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; }
  .status-item { display: inline-flex; align-items: center; gap: 8px; font-size: 11px; color: var(--color-subtext); cursor: pointer; }
  .swatch {
    position: relative; width: 26px; height: 26px; overflow: hidden; flex-shrink: 0;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  }
  .swatch input { position: absolute; inset: -4px; width: calc(100% + 8px); height: calc(100% + 8px); opacity: 0; cursor: pointer; border: none; padding: 0; }

  .save-row { display: flex; gap: 8px; margin-top: 8px; }
  .save-row .ap-input { flex: 1 1 0; }

  .act, .ghost {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    padding: 6px 10px; font-family: var(--font-mono), monospace; font-size: 10px;
    color: var(--color-subtext); background: transparent;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
    white-space: nowrap; transition: border-color 0.12s, color 0.12s;
  }
  .act:hover:not(:disabled), .ghost:hover { border-color: var(--color-accent); color: var(--color-text); }
  .act:disabled { opacity: 0.4; cursor: default; }
  .act--wide { width: 100%; white-space: normal; }
  .ghost { border-color: transparent; }

  .empty { margin: 10px 0 0; font-size: 11px; color: var(--color-subtext); }
  .themes { display: flex; flex-direction: column; gap: 6px; margin: 10px 0 0; padding: 0; list-style: none; }
  .theme-item {
    display: flex; align-items: center; gap: 6px; padding: 4px 6px 4px 4px;
    background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  }
  .theme-item--on { border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 8%, var(--color-surface)); }
  .theme-main {
    display: flex; align-items: center; gap: 10px; flex: 1 1 0; min-width: 0; padding: 4px;
    background: transparent; border: none; text-align: left; color: var(--color-text); cursor: pointer;
  }
  .theme-prev { display: inline-flex; width: 34px; height: 22px; flex-shrink: 0; overflow: hidden; border: 1px solid var(--color-border); border-radius: var(--radius-xs); }
  .theme-prev span { flex: 1; }
  .theme-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
  .theme-mode { margin-left: auto; font-family: var(--font-mono), monospace; font-size: 9px; color: var(--color-subtext2); }
  .rename { flex: 1 1 0; }
  .theme-actions { display: inline-flex; align-items: center; gap: 2px; flex-shrink: 0; }
  .icon { display: inline-flex; padding: 5px; color: var(--color-subtext); background: transparent; border: none; border-radius: var(--radius-xs); cursor: pointer; }
  .icon:hover { color: var(--color-text); background: var(--color-panel); }
  .icon--danger { color: var(--color-danger); }
  .confirm { font-size: 10px; color: var(--color-subtext); }

  .io-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; }
  .notice { font-size: 10px; font-family: var(--font-mono), monospace; }
  .notice--ok { color: var(--color-success); }
  .notice--error { color: var(--color-danger); }
</style>