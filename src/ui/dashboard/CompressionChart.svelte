<script lang="ts">
  // ── Types ────────────────────────────────────────────────────────────────────
  type Session = {
    date: string;
    files: number;
    ratio_pct: number;
    saved_mb: number;
    encode_secs: number;
  };

  let { sessions }: { sessions: Session[] } = $props();

  // ── Constantes SVG ───────────────────────────────────────────────────────────
  const DAYS   = 30;
  const W      = 556; // largeur de la zone de tracé
  const H      = 120; // hauteur de la zone de tracé
  const PAD_L  = 36;
  const PAD_R  = 8;
  const PAD_T  = 10;
  const PAD_B  = 26;
  const TOTAL_W = PAD_L + W + PAD_R;   // 600
  const TOTAL_H = PAD_T + H + PAD_B;   // 156

  // ── Helpers ──────────────────────────────────────────────────────────────────
  function isoDate(d: Date): string {
    return d.toISOString().slice(0, 10);
  }

  function toX(i: number): number {
    return PAD_L + (i / (DAYS - 1)) * W;
  }

  // yMin / yRange sont réactifs → accédés à l'intérieur des $derived.by
  function toY(v: number): number {
    return PAD_T + H - ((v - yMin) / yRange) * H;
  }

  // ── Slots 30 jours ───────────────────────────────────────────────────────────
  let slots = $derived.by(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Regrouper les sessions par date (clé YYYY-MM-DD)
    const byDate = new Map<string, number[]>();
    for (const s of sessions) {
      if (!s.date || s.ratio_pct <= 0) continue; // exclure invalides
      const key = s.date.slice(0, 10);
      if (!byDate.has(key)) byDate.set(key, []);
      byDate.get(key)!.push(s.ratio_pct);
    }

    // Générer les 30 slots consécutifs (du plus ancien au plus récent)
    const result: { date: string; label: string; value: number | null }[] = [];
    for (let i = DAYS - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const key  = isoDate(d);
      const vals = byDate.get(key);
      const avg  = vals ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      result.push({
        date:  key,
        label: `${d.getDate()}/${d.getMonth() + 1}`,
        value: avg,
      });
    }
    return result;
  });

  // ── Dérivés ──────────────────────────────────────────────────────────────────
  let validPoints = $derived(slots.filter((s) => s.value !== null));
  let showEmpty   = $derived(validPoints.length < 2);

  let yMin = $derived(
    showEmpty ? 0 : Math.max(0, Math.min(...validPoints.map((p) => p.value!)) - 5)
  );
  let yMax = $derived(
    showEmpty ? 100 : Math.min(100, Math.max(...validPoints.map((p) => p.value!)) + 5)
  );
  let yRange = $derived(Math.max(yMax - yMin, 5));

  // Ticks axe Y (4 valeurs)
  let yTicks = $derived.by((): number[] => {
    if (showEmpty) return [];
    const step = yRange / 3;
    return [0, 1, 2, 3].map((i) => yMin + step * i);
  });

  // Chemin de la ligne (segments séparés si données manquantes)
  let linePath = $derived.by(() => {
    if (showEmpty) return "";
    let path  = "";
    let inSeg = false;
    for (let i = 0; i < slots.length; i++) {
      const v = slots[i].value;
      if (v !== null) {
        const cmd = inSeg ? "L" : "M";
        path += `${cmd}${toX(i).toFixed(1)} ${toY(v).toFixed(1)} `;
        inSeg = true;
      } else {
        inSeg = false;
      }
    }
    return path.trim();
  });

  // Zone de remplissage sous la courbe (par segment)
  let areaPath = $derived.by(() => {
    if (showEmpty) return "";
    const bottom = (PAD_T + H).toFixed(1);

    // Construire les segments continus
    const segments: { i: number; v: number }[][] = [];
    let cur: { i: number; v: number }[] = [];
    for (let i = 0; i < slots.length; i++) {
      const v = slots[i].value;
      if (v !== null) {
        cur.push({ i, v });
      } else if (cur.length) {
        segments.push(cur);
        cur = [];
      }
    }
    if (cur.length) segments.push(cur);

    return segments
      .map((seg) => {
        const first = `${toX(seg[0].i).toFixed(1)} ${bottom}`;
        const pts   = seg.map((p) => `L${toX(p.i).toFixed(1)} ${toY(p.v).toFixed(1)}`).join(" ");
        const last  = `L${toX(seg[seg.length - 1].i).toFixed(1)} ${bottom}`;
        return `M${first} ${pts} ${last}Z`;
      })
      .join(" ");
  });

  // ── Hover ────────────────────────────────────────────────────────────────────
  let hoveredIdx = $state<number | null>(null);
  let hovered    = $derived(hoveredIdx !== null ? slots[hoveredIdx] : null);

  // Largeur d'une zone de capture par slot
  const zoneW = W / DAYS;
</script>

<!-- ─────────────────────────────────────────────────────────────────────────── -->
<div class="chart-wrap">

  <!-- En-tête -->
  <div class="chart-header">
    <span class="chart-title">Compression — 30 derniers jours</span>
    {#if hovered && hovered.value !== null}
      <span class="chart-hovered">
        {hovered.label} · −{hovered.value.toFixed(1)} %
      </span>
    {:else if !showEmpty}
      <span class="chart-hint">{validPoints.length} jour{validPoints.length > 1 ? "s" : ""} avec données</span>
    {/if}
  </div>

  <!-- État vide -->
  {#if showEmpty}
    <div class="chart-empty">
      {#if validPoints.length === 0}
        Aucune activité récente (fenêtre 30 jours)
      {:else}
        Pas encore assez de données — lancez au moins 2 sessions
      {/if}
    </div>

  <!-- SVG chart -->
  {:else}
    <div class="chart-svg-wrap" role="img" aria-label="Graphique compression 30 jours">
      <svg
        viewBox="0 0 {TOTAL_W} {TOTAL_H}"
        preserveAspectRatio="none"
        class="chart-svg"
        aria-hidden="true"
      >
        <!-- Grille horizontale -->
        {#each yTicks as tick}
          <line
            x1={PAD_L} x2={PAD_L + W}
            y1={toY(tick).toFixed(1)} y2={toY(tick).toFixed(1)}
            stroke="var(--color-border)"
            stroke-width="1"
          />
        {/each}

        <!-- Repère à 0 % de compression (= aucun gain) si dans la plage -->
        {#if yMin === 0}
          <line
            x1={PAD_L} x2={PAD_L + W}
            y1={toY(0).toFixed(1)} y2={toY(0).toFixed(1)}
            stroke="var(--color-border)"
            stroke-width="1"
            stroke-dasharray="3 3"
          />
        {/if}

        <!-- Zone de remplissage -->
        <path d={areaPath} fill="var(--color-accent)" opacity="0.09" />

        <!-- Ligne principale -->
        <path
          d={linePath}
          fill="none"
          stroke="var(--color-accent)"
          stroke-width="1.8"
          stroke-linejoin="round"
          stroke-linecap="round"
        />

        <!-- Labels axe Y -->
        {#each yTicks as tick}
          <text
            x={PAD_L - 5}
            y={(toY(tick) + 3.5).toFixed(1)}
            text-anchor="end"
            class="ax-label"
          >{tick.toFixed(0)}%</text>
        {/each}

        <!-- Labels axe X : J0, J7, J14, J21, J29 -->
        {#each slots as slot, i}
          {#if i === 0 || i === DAYS - 1 || i % 7 === 0}
            <text
              x={toX(i).toFixed(1)}
              y={PAD_T + H + 17}
              text-anchor="middle"
              class="ax-label"
            >{slot.label}</text>
          {/if}
        {/each}

        <!-- Points de données -->
        {#each slots as slot, i}
          {#if slot.value !== null}
            <circle
              cx={toX(i).toFixed(1)}
              cy={toY(slot.value).toFixed(1)}
              r={hoveredIdx === i ? 4 : 2.5}
              fill={hoveredIdx === i ? "var(--color-accent)" : "var(--color-panel)"}
              stroke="var(--color-accent)"
              stroke-width="1.5"
              style="transition: r calc(0.1s * var(--motion-scale, 1)), fill calc(0.1s * var(--motion-scale, 1));"
            />
          {/if}
        {/each}

        <!-- Zones de capture hover (rectangles invisibles) -->
        {#each slots as _, i}
          <rect
            role="presentation"
            x={(toX(i) - zoneW / 2).toFixed(1)}
            y={PAD_T}
            width={zoneW.toFixed(1)}
            height={H}
            fill="transparent"
            onmouseenter={() => (hoveredIdx = i)}
            onmouseleave={() => (hoveredIdx = null)}
          />
        {/each}
      </svg>
    </div>
  {/if}
</div>

<style>
  /* ── Conteneur ── */
  .chart-wrap {
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    padding: 14px 16px 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  /* ── En-tête ── */
  .chart-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 16px;
  }
  .chart-title {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }
  .chart-hovered {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-accent);
  }
  .chart-hint {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
  }

  /* ── État vide ── */
  .chart-empty {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 72px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    text-align: center;
  }

  /* ── SVG ── */
  .chart-svg-wrap {
    width: 100%;
    /* donne une hauteur fixe proportionnelle au viewBox */
  }
  .chart-svg {
    width: 100%;
    height: 156px;   /* = TOTAL_H */
    display: block;
    overflow: visible;
  }

  /* Les textes SVG héritent de la police via CSS (fill via attribut class) */
  :global(.chart-svg .ax-label) {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    fill: var(--color-subtext);
  }
</style>