<!-- style-allow-file: couleurs de marque Discord (aperçu fidèle du message) ; color="#fff" de l'icône Check inclus -->
<script lang="ts">
  import { Check, X, Film } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Button, Field } from "#components/base";
  import ServiceFoot from "#components/setting/service/ServiceFoot.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import {
    renderDiscordMarkdown, embedColorHex, previewTimeLabel, layoutFields,
    type DiscordPayload,
  } from "#lib/stores/prefs/discordPreview";

  type FieldDef = { id: string; label: string; default?: boolean };

  const NOTIF_VARS: Record<string, string[]> = {
    summary: [
      "{files}",
      "{success}",
      "{errors}",
      "{cancelled}",
      "{gain}",
      "{saved}",
      "{duration}",
    ],
    start: ["{files}", "{size}", "{crf}", "{preset}", "{audio}"],
    file_done: [
      "{file}",
      "{size_before}",
      "{size_after}",
      "{gain}",
      "{saved}",
      "{duration}",
      "{crf}",
      "{preset}",
      "{codec}",
    ],
    error: ["{file}", "{error}"],
    progress: [
      "{file}",
      "{index}",
      "{total}",
      "{percent}",
      "{speed}",
      "{remaining}",
    ],
  };

  /** Précisions affichées au survol d'une puce (clé : `notifType.fieldId`). */
  const FIELD_HINTS: Record<string, string> = {
    "file_done.codec":
      "Codec vidéo de sortie : H265 (HEVC) ou H264 ; « Copie » si la vidéo n'est pas ré-encodée. Variable de note : {codec}.",
  };

  let {
    notifType, label, catalog, discordFields, note, onNoteChange, interval, onIntervalChange,
    onToggleField, onToggleAllFields, canTest, onTest, off = false, oncommands,
  }: {
    notifType: string;
    label: string;
    catalog: Record<string, FieldDef[]>;
    discordFields: Record<string, string[]>;
    note: string;
    onNoteChange: (note: string) => void;
    /** Secondes entre deux messages (avancement seulement). */
    interval?: number;
    onIntervalChange: (val: number) => void;
    onToggleField: (notifType: string, fieldId: string) => void;
    onToggleAllFields: (notifType: string, enable: boolean) => void;
    /** Token + salon des messages disponibles : l'envoi d'un exemple est possible. */
    canTest: boolean;
    /** Envoie un exemple de ce type ; rejette avec le message d'erreur de Discord. */
    onTest: (notifType: string) => Promise<void>;
    /** Le message est coupé : son contenu reste réglable. */
    off?: boolean;
    oncommands: () => void;
  } = $props();

  const uid = $props.id();
  let noteEl = $state<HTMLTextAreaElement | null>(null);

  /** Insère une variable à la place du curseur, puis le remet juste après. */
  function insertVariable(variable: string) {
    const start = noteEl?.selectionStart ?? note.length;
    const end = noteEl?.selectionEnd ?? note.length;
    onNoteChange((note.slice(0, start) + variable + note.slice(end)).slice(0, 500));
    requestAnimationFrame(() => {
      noteEl?.focus({ preventScroll: true });
      noteEl?.setSelectionRange(start + variable.length, start + variable.length);
    });
  }

  const fields = $derived(catalog[notifType] ?? []);
  /** Champs actifs : ceux enregistrés, ou les défauts du catalogue si rien n'est configuré. */
  const active = $derived(discordFields[notifType] ?? fields.filter((f) => f.default !== false).map((f) => f.id));

  // ── Aperçu : le message exact que Discord recevrait (construit côté Rust) ──
  let preview = $state<DiscordPayload | null>(null);

  $effect(() => {
    const type = notifType;
    const shown = [...active];
    const text = note;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const p = await invoke<DiscordPayload>("preview_discord_embed", { notifType: type, fields: shown, note: text });
        if (!stale) preview = p;
      } catch {
        if (!stale) preview = null;
      }
    }, 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  });

  // ── Envoi d'un exemple dans le salon des messages ────────────────────────────
  let testState = $state<"idle" | "sending" | "ok" | "error">("idle");
  let testError = $state("");
  let resetTimer: ReturnType<typeof setTimeout> | undefined;

  async function runTest() {
    testState = "sending";
    testError = "";
    try {
      await onTest(notifType);
      testState = "ok";
    } catch (e) {
      testState = "error";
      testError = String(e);
    }
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      if (testState !== "sending") testState = "idle";
    }, 4000);
  }

  $effect(() => () => clearTimeout(resetTimer));

  const clampInterval = (n: number) => (Number.isFinite(n) ? Math.min(300, Math.max(10, Math.round(n))) : 30);
</script>

<!-- Contenu d'un message : ce qu'il contient, sa note, puis l'aperçu exact. -->
<ServicePanel title={label} note={off ? "Ce message est coupé, son contenu reste réglable" : "Ce message est envoyé"}>
  <div class="nr">
    <div class="nr-head">
      <span>Contenu du message</span>
      <span class="nr-acts">
        <Button variant="ghost" size="sm" onclick={() => onToggleAllFields(notifType, true)} aria-label="Cocher tous les champs">Tout</Button>
        <Button variant="ghost" size="sm" onclick={() => onToggleAllFields(notifType, false)} aria-label="Décocher tous les champs">Aucun</Button>
      </span>
    </div>
    <div class="nr-fields">
      {#each fields as f (f.id)}
        <label title={FIELD_HINTS[`${notifType}.${f.id}`]}>
          <input type="checkbox" checked={active.includes(f.id)} onchange={() => onToggleField(notifType, f.id)} />{f.label}
        </label>
      {/each}
    </div>

    {#if interval !== undefined}
      <div class="nr-every">
        <label for="{uid}-every">Toutes les</label>
        <Field
          id="{uid}-every"
          type="number"
          class="nr-num"
          value={interval}
          onchange={(e) => {
            const el = e.currentTarget as HTMLInputElement;
            const v = clampInterval(Number(el.value));
            el.value = String(v);
            onIntervalChange(v);
          }}
          min="10"
          max="300"
        />
        <span>secondes, entre 10 et 300</span>
      </div>
    {/if}

    <label class="nr-sub" for="{uid}-note">Note ajoutée à la fin</label>
    <textarea
      id="{uid}-note"
      bind:this={noteEl}
      rows="2"
      maxlength="500"
      placeholder="Facultatif"
      class="ctl-input ctl-input--multi"
      value={note}
      oninput={(e) => onNoteChange(e.currentTarget.value)}
    ></textarea>
    <div class="nr-vars">
      <span>Insérer :</span>
      {#each NOTIF_VARS[notifType] ?? [] as v (v)}
        <Button variant="ghost" size="sm" class="var-chip font-mono" title="Insérer {v} dans la note" onclick={() => insertVariable(v)}>{v}</Button>
      {/each}
      <span class="nr-count">{note.length}/500</span>
    </div>
    <span class="nr-sub">Aperçu, avec un exemple</span>
    <!-- Hauteur de la rangée : cocher un champ change l'aperçu, pas la page. -->
    <div class="embed-mock-wrap" role="group" aria-label="Aperçu du message « {label} »">
    {#if preview}
        <div class="embed-mock-meta">
          <span class="embed-mock-avatar" aria-hidden="true"><Film class="w-2.5 h-2.5" color="#fff" /></span>
          <span class="embed-mock-botname">RenCodeX</span>
          <span class="embed-mock-bot-tag">BOT</span>
          <span class="embed-mock-timestamp">{previewTimeLabel(preview.embeds?.[0]?.timestamp)}</span>
        </div>
        {#if preview.content}
          <div class="embed-mock-content">{@html renderDiscordMarkdown(preview.content)}</div>
        {/if}
        {#each preview.embeds ?? [] as e}
          <div class="embed-mock">
            <div class="embed-mock-bar" style="background: {embedColorHex(e.color)}"></div>
            <div class="embed-mock-body">
              {#if e.title}
                <div class="embed-mock-title">{e.title}</div>
              {/if}
              {#each layoutFields(e.fields ?? []) as fieldRow}
                <div class="embed-mock-row" class:embed-mock-row--inline={fieldRow[0].inline}>
                  {#each fieldRow as f}
                    <div class="embed-mock-field">
                      <div class="embed-mock-field-name">{f.name}</div>
                      <div class="embed-mock-field-value">{@html renderDiscordMarkdown(f.value)}</div>
                    </div>
                  {/each}
                </div>
              {/each}
              {#if (e.fields ?? []).length === 0}
                <div class="embed-mock-empty">Aucun champ sélectionné : seuls le titre et le pied de page seront envoyés.</div>
              {/if}
              {#if e.footer?.text}
                <div class="embed-mock-footer">{e.footer.text}</div>
              {/if}
            </div>
          </div>
        {/each}
    {:else}
      <p class="embed-mock-empty">Aperçu indisponible.</p>
    {/if}
    </div>
  </div>
  <div class="nr-gap"></div>
  <ServiceFoot>
    <Button variant="secondary" busy={testState === "sending"} disabled={!canTest}
      title={canTest ? "Envoie cet exemple dans le salon des messages" : "Il faut un token et un salon des messages"} onclick={runTest}>Envoyer un exemple</Button>
    {#if testState === "ok"}<span class="nr-ok" role="status"><Check class="ico-sm" aria-hidden="true" /> Envoyé</span>
    {:else if testError}<span class="nr-ko" role="alert"><X class="ico-sm" aria-hidden="true" /> {testError}</span>{/if}
    <Button variant="ghost" class="nr-cmds" onclick={oncommands}>Commandes à taper dans Discord…</Button>
  </ServiceFoot>
</ServicePanel>

<style>
  .nr { flex: 1 0 auto; display: flex; flex-direction: column; gap: var(--sp-4); padding-top: var(--sp-4); border-top: 1px solid var(--color-border); font-size: var(--fs-sm); color: var(--color-text); }
  .nr-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); min-height: var(--ctl-h-sm); font-size: var(--fs-xs); color: var(--color-subtext); }
  .nr-gap { flex: none; height: var(--sp-5); }
  :global(.btn.nr-cmds) { margin-left: auto; }
  .nr-acts { display: flex; margin-left: auto; }
  .nr-sub { font-size: var(--fs-xs); color: var(--color-subtext); }
  .nr-fields { display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--ctl-h-lg) * 4), 1fr)); gap: var(--sp-3) var(--sp-5); }
  .nr-fields label { display: flex; align-items: flex-start; gap: var(--sp-3); min-width: 0; line-height: 1.42; }
  .nr-every { display: flex; align-items: center; gap: var(--sp-3); }
  .nr-every :global(.nr-num) { width: calc(var(--ctl-h-lg) * 2); }
  .nr-every span { color: var(--color-subtext); }
  .nr-vars { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Variables insérables : des jetons de code (police mono), sur un bouton discret. */
  .nr-vars :global(.btn.var-chip) { padding: 0 var(--sp-2); font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  .nr-vars :global(.btn.var-chip:hover) { color: var(--color-text); }
  .nr-count { margin-left: auto; font-variant-numeric: tabular-nums; }
  .nr-ok, .nr-ko { display: inline-flex; align-items: center; gap: var(--sp-2); min-width: 0; font-size: var(--fs-xs); line-height: 1.42; overflow-wrap: anywhere; }
  .nr-ok { color: var(--color-success); }
  .nr-ko { color: var(--color-danger); }
  /* Maquette fidèle du thème sombre de Discord (couleurs fixes : c'est Discord qui affiche). */
  .embed-mock-wrap {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 10px 10px;
    border-radius: 6px;
    background: #313338;
    border: 1px solid #1e1f22;
    box-sizing: border-box;
    flex: 1 1 200px;
    min-height: 200px;
    height: 0;
    overflow-y: auto;
  }
  .embed-mock-meta {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .embed-mock-avatar {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: #5865f2;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 10px;
    flex-shrink: 0;
  }
  .embed-mock-botname {
    font-size: var(--fs-xs);
    font-weight: 600;
    color: #f2f3f5;
  }
  .embed-mock-bot-tag {
    font-size: var(--fs-2xs);
    font-weight: 700;
    padding: 0 4px;
    border-radius: 3px;
    background: #5865f2;
    color: #fff;
    line-height: 1.5;
  }
  .embed-mock-timestamp {
    font-size: var(--fs-2xs);
    color: #949ba4;
    white-space: nowrap;
  }
  .embed-mock-content {
    font-size: var(--fs-xs);
    color: #dbdee1;
    line-height: 1.4;
    padding-left: 23px;
  }
  .embed-mock {
    display: flex;
    border-radius: 4px;
    overflow: hidden;
    background: #2b2d31;
    margin-left: 23px;
  }
  .embed-mock-bar {
    width: 4px;
    flex-shrink: 0;
  }
  .embed-mock-body {
    padding: 8px 10px 8px 12px;
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .embed-mock-title {
    font-size: var(--fs-sm);
    font-weight: 600;
    color: #f2f3f5;
  }
  .embed-mock-row {
    display: grid;
    grid-template-columns: 1fr;
    gap: 6px 12px;
  }
  .embed-mock-row--inline {
    grid-template-columns: repeat(auto-fit, minmax(84px, 1fr));
  }
  .embed-mock-field {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }
  .embed-mock-field-name {
    font-size: var(--fs-2xs);
    font-weight: 700;
    color: #f2f3f5;
  }
  .embed-mock-field-value {
    font-size: var(--fs-2xs);
    color: #dbdee1;
    line-height: 1.45;
    word-break: break-word;
  }
  .embed-mock-field-value :global(.dc-code),
  .embed-mock-content :global(.dc-code) {
    font-family: var(--font-mono), monospace;
    padding: 0 3px;
    border-radius: 3px;
    background: #1e1f22;
  }
  .embed-mock-field-value :global(.dc-pre) {
    margin: 2px 0 0;
    padding: 6px 8px;
    font-family: var(--font-mono), monospace;
    white-space: pre-wrap;
    border-radius: 4px;
    background: #1e1f22;
    border: 1px solid #1a1b1e;
  }
  .embed-mock-field-value :global(.dc-time) {
    color: #c9cdfb;
    background: rgba(88, 101, 242, 0.3);
    padding: 0 3px;
    border-radius: 3px;
  }
  .embed-mock-footer {
    font-size: var(--fs-2xs);
    color: #949ba4;
    padding-top: 2px;
  }
  .embed-mock-empty { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
