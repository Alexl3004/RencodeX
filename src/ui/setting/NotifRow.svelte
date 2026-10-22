<!-- style-allow-file: couleurs de marque Discord (aperçu fidèle du message) ; color="#fff" de l'icône Check inclus -->
<script lang="ts">
  import { Check, Send, X, Clapperboard, CircleCheck, TrendingUp, Flag, TriangleAlert, StickyNote, Film } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import {
    renderDiscordMarkdown, embedColorHex, previewTimeLabel, layoutFields,
    type DiscordPayload,
  } from "$lib/stores/prefs/discordPreview";

  type FieldDef = { id: string; label: string; default?: boolean };

  type NotifRowDef = {
    key: string;
    notifType: string;
    label: string;
    desc: string;
    icon?: unknown;
    embedTitle: string;
  };

  const NOTIF_ICONS: Record<string, typeof Check> = {
    start: Clapperboard,
    file_done: CircleCheck,
    progress: TrendingUp,
    summary: Flag,
    error: TriangleAlert,
  };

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
    row,
    isOn,
    catalog,
    discordFields,
    discordCustomNotes,
    discordProgressInterval,
    onToggle,
    onToggleField,
    onToggleAllFields,
    onInsertVariable,
    onProgressIntervalChange,
    canTest,
    onTest,
    textareaRef = $bindable(),
  }: {
    row: NotifRowDef;
    isOn: boolean;
    catalog: Record<string, FieldDef[]>;
    discordFields: Record<string, string[]>;
    discordCustomNotes: Record<string, string>;
    discordProgressInterval: number;
    onToggle: () => void;
    onToggleField: (notifType: string, fieldId: string) => void;
    onToggleAllFields: (notifType: string, enable: boolean) => void;
    onInsertVariable: (notifType: string, variable: string) => void;
    onProgressIntervalChange: (val: number) => void;
    /** Token + salon de logs disponibles : l'envoi d'un exemple est possible. */
    canTest: boolean;
    /** Envoie un exemple de ce type ; rejette avec le message d'erreur de Discord. */
    onTest: (notifType: string) => Promise<void>;
    textareaRef?: HTMLTextAreaElement;
  } = $props();

  /** Champs actifs : ceux enregistrés, ou les défauts du catalogue si rien n'est configuré. */
  function currentFields(notifType: string): string[] {
    return (
      discordFields[notifType] ??
      (catalog[notifType] ?? []).filter((f) => f.default !== false).map((f) => f.id)
    );
  }

  function isFieldEnabled(notifType: string, fieldId: string): boolean {
    return currentFields(notifType).includes(fieldId);
  }

  function activeFieldCount(notifType: string): number {
    return currentFields(notifType).length;
  }

  function totalFieldCount(notifType: string): number {
    return catalog[notifType]?.length ?? 0;
  }

  let Icon = $derived(NOTIF_ICONS[row.notifType]);
  let hasFields = $derived((catalog[row.notifType] ?? []).length > 0);
  let active = $derived(activeFieldCount(row.notifType));
  let total = $derived(totalFieldCount(row.notifType));
  let note = $derived(discordCustomNotes[row.notifType] ?? "");

  // ── Aperçu : le message exact que Discord recevrait (construit côté Rust) ──
  let preview = $state<DiscordPayload | null>(null);

  $effect(() => {
    const type = row.notifType;
    const fields = [...currentFields(type)];
    const text = note;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const p = await invoke<DiscordPayload>("preview_discord_embed", { notifType: type, fields, note: text });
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

  // ── Envoi d'un exemple dans le salon de logs ───────────────────────────────
  let testState = $state<"idle" | "sending" | "ok" | "error">("idle");
  let testError = $state("");
  let resetTimer: ReturnType<typeof setTimeout> | undefined;

  async function runTest() {
    testState = "sending";
    testError = "";
    try {
      await onTest(row.notifType);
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

<div class="discord-card" class:discord-card--off={!isOn}>
  <!-- En-tête -->
  <div class="discord-card-header">
    <div class="discord-card-header-main">
      <span class="discord-card-icon" aria-hidden="true">
        {#if Icon}<Icon class="w-4 h-4" />{/if}
      </span>
      <div class="min-w-0">
        <span class="discord-card-title">{row.label}</span>
        <p class="discord-card-desc">{row.desc}</p>
      </div>
    </div>

    <div class="discord-card-header-actions">
      {#if hasFields}
        <span
          class="field-badge"
          class:field-badge--warn={isOn && active === 0}
          title="{active}/{total} champs actifs"
        >
          {active}/{total}
        </span>
      {/if}
      <button
        type="button"
        role="switch"
        aria-checked={isOn}
        onclick={onToggle}
        class="toggle {isOn ? 'on' : ''}"
        aria-label={row.label}
      ></button>
    </div>
  </div>

  <!-- Intervalle progression -->
  {#if row.key === "discord_notify_progress" && isOn}
    <div class="discord-card-subfield">
      <label for="discord-progress-interval" class="field-label"
        >Intervalle entre deux messages (secondes)</label
      >
      <input
        id="discord-progress-interval"
        type="number"
        value={discordProgressInterval}
        oninput={(e) =>
          onProgressIntervalChange(
            Number((e.currentTarget as HTMLInputElement).value),
          )}
        onchange={(e) => {
          const el = e.currentTarget as HTMLInputElement;
          const v = clampInterval(Number(el.value));
          el.value = String(v);
          onProgressIntervalChange(v);
        }}
        min="10"
        max="300"
        placeholder="30"
        class="field-input w-full px-3 py-2"
      />
      <p class="field-hint">Entre 10 et 300 s. Un nouveau message est posté à chaque intervalle pendant l'encodage.</p>
    </div>
  {/if}

  {#if hasFields}
    <div class="discord-card-body">
      <!-- Header champs -->
      <div class="fields-panel-header">
        <span
          class="text-2xs text-subtext"
          >Champs affichés dans le message</span
        >
        <div class="flex gap-2">
          <button
            type="button"
            class="micro-btn"
            onclick={() => onToggleAllFields(row.notifType, true)}
            aria-label="Tout activer">Tout</button
          >
          <button
            type="button"
            class="micro-btn"
            onclick={() => onToggleAllFields(row.notifType, false)}
            aria-label="Tout désactiver">Aucun</button
          >
        </div>
      </div>

      <!-- Liste des chips -->
      <div class="fields-list">
        {#each catalog[row.notifType] ?? [] as field}
          {@const enabled = isFieldEnabled(row.notifType, field.id)}
          <button
            type="button"
            class="field-chip"
            class:field-chip--on={enabled}
            aria-pressed={enabled}
            aria-label={field.label}
            title={FIELD_HINTS[`${row.notifType}.${field.id}`]}
            onclick={() => onToggleField(row.notifType, field.id)}
          >
            {#if enabled}
              <Check class="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
            {/if}
            <span>{field.label}</span>
          </button>
        {/each}
      </div>

      <!-- Note personnalisée -->
      <div class="custom-note-block">
        <label
          class="text-2xs text-subtext"
          for="custom-note-{row.notifType}"
        >
          <StickyNote class="w-3 h-3 inline-block align-[-2px] mr-1" aria-hidden="true" />Note personnalisée
        </label>
        <textarea
          id="custom-note-{row.notifType}"
          bind:this={textareaRef}
          rows="2"
          maxlength="500"
          placeholder="Texte libre ajouté en dernier champ du message (optionnel)…"
          class="custom-note-textarea"
          value={note}
          oninput={(e) => {
            // handled by parent via discordCustomNotes binding
          }}
          onchange={(e) => {
            discordCustomNotes[row.notifType] = (
              e.currentTarget as HTMLTextAreaElement
            ).value;
          }}
        ></textarea>
        <div class="custom-note-footer">
          <div class="custom-note-vars">
            {#each NOTIF_VARS[row.notifType] ?? [] as v}
              <button
                type="button"
                class="var-chip"
                title="Cliquer pour insérer {v} dans la note"
                onclick={() => onInsertVariable(row.notifType, v)}>{v}</button
              >
            {/each}
          </div>
          <div class="custom-note-counter">{note.length}/500</div>
        </div>
      </div>

      <!-- Aperçu : message exact (données d'exemple) + envoi d'un exemple -->
      <div class="embed-preview" aria-label="Aperçu de la notification Discord">
        <div class="embed-preview-head">
          <span class="embed-preview-label">Aperçu <span class="embed-preview-hint">· données d'exemple</span></span>
          <button
            type="button"
            class="micro-btn test-row-btn"
            class:test-row-btn--ok={testState === "ok"}
            class:test-row-btn--err={testState === "error"}
            disabled={testState === "sending" || !canTest}
            title={canTest
              ? "Poste cet exemple dans le salon de logs"
              : "Renseignez un token et un salon de logs (onglet Bot)"}
            onclick={runTest}
          >
            {#if testState === "sending"}
              Envoi…
            {:else if testState === "ok"}
              <Check class="w-2.5 h-2.5" aria-hidden="true" /> Envoyé
            {:else if testState === "error"}
              <X class="w-2.5 h-2.5" aria-hidden="true" /> Échec
            {:else}
              <Send class="w-2.5 h-2.5" aria-hidden="true" /> Envoyer cet exemple
            {/if}
          </button>
        </div>

        {#if testError}
          <p class="test-error" role="alert">{testError}</p>
        {/if}

        {#if preview}
          <div class="embed-mock-wrap">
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
          </div>
        {:else}
          <p class="embed-mock-empty">Aperçu indisponible.</p>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .discord-card {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-panel2, var(--color-panel));
    overflow: hidden;
    transition:
      opacity calc(0.15s * var(--motion-scale, 1)),
      border-color calc(0.15s * var(--motion-scale, 1));
  }
  .discord-card--off {
    opacity: 0.55;
  }

  .discord-card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 7px 9px;
  }
  .discord-card-header-main {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .discord-card-icon {
    display: inline-flex;
    color: var(--color-accent);
    font-size: var(--fs-md);
    line-height: 1;
    flex-shrink: 0;
  }
  .discord-card-title {
    font-size: var(--fs-xs);
    color: var(--color-text);
    display: block;
  }
  .discord-card-desc {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
    margin-top: 1px;
  }
  .discord-card-header-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }
  .discord-card-subfield {
    padding: 0 9px 7px;
  }

  .field-badge {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    padding: 1px 5px;
    border-radius: var(--r-ctl);
    background: color-mix(in srgb, var(--color-accent) 15%, transparent);
    color: var(--color-accent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 25%, transparent);
    white-space: nowrap;
    cursor: default;
  }
  .field-badge--warn {
    background: color-mix(
      in srgb,
      var(--color-danger) 15%,
      transparent
    );
    color: var(--color-danger);
    border-color: color-mix(
      in srgb,
      var(--color-danger) 25%,
      transparent
    );
  }

  .discord-card-body {
    padding: 7px 9px 9px;
    border-top: 1px solid var(--color-border);
    background: var(--color-surface);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .fields-panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .micro-btn {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    padding: 2px 6px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border);
    background: var(--color-panel2, var(--color-panel));
    color: var(--color-subtext);
    cursor: pointer;
    transition:
      background calc(0.1s * var(--motion-scale, 1)),
      color calc(0.1s * var(--motion-scale, 1));
  }
  .micro-btn:hover {
    background: var(--color-border);
    color: var(--color-text);
  }

  .fields-list {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .field-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    padding: 3px 8px;
    border-radius: var(--r-ctl);
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition:
      background calc(0.1s * var(--motion-scale, 1)),
      color calc(0.1s * var(--motion-scale, 1)),
      border-color calc(0.1s * var(--motion-scale, 1));
    white-space: nowrap;
  }
  .field-chip:hover {
    background: color-mix(in srgb, var(--color-border) 60%, transparent);
    color: var(--color-text);
  }
  .field-chip--on {
    background: color-mix(in srgb, var(--color-accent) 18%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 40%, transparent);
    color: var(--color-accent);
  }
  .field-chip--on:hover {
    background: color-mix(in srgb, var(--color-accent) 28%, transparent);
  }

  .custom-note-block {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding-top: 10px;
    border-top: 1px solid var(--color-border);
  }
  .custom-note-footer {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }
  .custom-note-vars {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    flex: 1;
  }
  .var-chip {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    padding: 2px 7px;
    border-radius: var(--r-ctl);
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 25%, transparent);
    color: var(--color-accent);
    cursor: pointer;
    transition:
      background calc(0.1s * var(--motion-scale, 1)),
      transform calc(0.08s * var(--motion-scale, 1));
  }
  .var-chip:hover {
    background: color-mix(in srgb, var(--color-accent) 22%, transparent);
  }
  .var-chip:active {
    transform: scale(0.95);
  }

  .custom-note-textarea {
    width: 100%;
    resize: vertical;
    min-height: 46px;
    padding: 7px 10px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    line-height: 1.45;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
    outline: none;
    transition: border-color calc(0.12s * var(--motion-scale, 1));
  }
  .custom-note-textarea:focus {
    border-color: var(--color-accent);
  }
  .custom-note-textarea::placeholder {
    color: var(--color-subtext2);
  }
  .custom-note-counter {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    text-align: right;
  }

  .embed-preview {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .embed-preview-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .embed-preview-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
  }
  .embed-preview-hint {
    color: var(--color-subtext);
  }
  .test-row-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }
  .test-row-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .test-row-btn--ok {
    color: var(--color-success, var(--color-accent));
    border-color: color-mix(in srgb, var(--color-success, var(--color-accent)) 45%, transparent);
  }
  .test-row-btn--err {
    color: var(--color-danger);
    border-color: color-mix(in srgb, var(--color-danger) 45%, transparent);
  }
  .test-error {
    margin: 0;
    padding: 6px 8px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    line-height: 1.5;
    color: var(--color-danger);
    background: color-mix(in srgb, var(--color-danger) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-danger) 28%, transparent);
    border-radius: var(--radius-sm);
    word-break: break-word;
  }

  /* Maquette fidèle du thème sombre de Discord (couleurs fixes : c'est Discord qui affiche). */
  .embed-mock-wrap {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 10px 10px;
    border-radius: 6px;
    background: #313338;
    border: 1px solid #1e1f22;
    max-width: 520px;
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
    font-size: 9px;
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
    grid-template-columns: repeat(3, minmax(0, 1fr));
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
    font-size: 9px;
    color: #949ba4;
    padding-top: 2px;
  }
  .embed-mock-empty {
    margin: 0;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
  }
  .field-hint {
    margin: 4px 0 0;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2, var(--color-subtext));
    line-height: 1.5;
  }

  .field-label {
    display: block;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    margin-bottom: 4px;
  }
  .field-input {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    color: var(--color-text);
    border-radius: var(--radius-sm);
    outline: none;
    transition: border-color calc(0.12s * var(--motion-scale, 1));
  }
  .field-input:focus {
    border-color: var(--color-accent);
  }
</style>