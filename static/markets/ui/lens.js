(function () {
  "use strict";

  const page = document.body;
  const slug = page.dataset.marketSlug;
  const state = { data: null, range: "6M", rows: [], focusIndex: -1, ratioRows: [], ratioFocusIndex: -1, selectedStructureIndex: 0, distributionCenter: "spot", livePeerRow: null };
  const liveFeed = { chartTimer: null };
  const NS = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);

  function text(id, value) {
    const node = $(id);
    if (node) node.textContent = value == null ? "—" : String(value);
  }

  function number(value, digits) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed.toFixed(digits == null ? 2 : digits) : "—";
  }

  function percent(value, digits) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return "—";
    return `${parsed >= 0 ? "+" : ""}${parsed.toFixed(digits == null ? 2 : digits)}%`;
  }

  function candleWidthForRows(rows, x, plotWidth) {
    const countWidth = plotWidth / Math.max(rows.length, 1) * .72;
    const centers = [...new Set(rows.map((row) => Number(x(row.d))).filter(Number.isFinite))].sort((left, right) => left - right);
    let nearestGap = Infinity;
    for (let index = 1; index < centers.length; index += 1) {
      const gap = centers[index] - centers[index - 1];
      if (gap > 0) nearestGap = Math.min(nearestGap, gap);
    }
    const spacingWidth = Number.isFinite(nearestGap) ? nearestGap * .82 : countWidth;
    return Math.max(2.4, Math.min(10, countWidth, spacingWidth));
  }

  function priceDomainForValues(values) {
    const finite = values.map(Number).filter(Number.isFinite);
    if (!finite.length) return { low: 0, high: 1 };
    const observedLow = Math.min(...finite);
    const observedHigh = Math.max(...finite);
    const observedRange = Math.max(observedHigh - observedLow, 0);
    const priceMagnitude = Math.max(Math.abs(observedLow), Math.abs(observedHigh), 1e-8);
    const pad = Math.max(observedRange * .09, priceMagnitude * .015, 1e-8);
    return {
      low: Math.max(0, observedLow - pad),
      high: observedHigh + pad,
    };
  }

  function structureImpliedVolPct(play) {
    const optionLegs = [play && play.put, play && play.call].filter(Boolean);
    const impliedVols = optionLegs.map((leg) => Number(leg.impliedVolPct)).filter(Number.isFinite);
    return impliedVols.length
      ? impliedVols.reduce((total, value) => total + value, 0) / impliedVols.length
      : NaN;
  }

  function liveClockLabel(value) {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit", minute: "2-digit", second: "2-digit",
      hour12: false, timeZone: "UTC",
    }).format(value);
  }

  // The historical series uses New York trading dates, including weekends for perps.
  const marketDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" });
  function canExtendHistory(data, day) {
    const gap = Date.parse(day) - Date.parse(data.perp.at(-1)?.d);
    return gap === 0 || (gap === 86400000 && !data.perp.at(-1).live);
  }

  function upsertLivePerpCandle(data, price, now) {
    const rows = data && Array.isArray(data.perp) ? data.perp : [];
    const observedAt = now instanceof Date ? now : new Date();
    const currentPrice = Number(price);
    if (!rows.length || !(currentPrice > 0) || Number.isNaN(observedAt.getTime())) return false;
    const today = marketDate.format(observedAt);
    const last = rows[rows.length - 1];
    if (!canExtendHistory(data, today)) return false;

    let row = last;
    if (String(last.d || "") < today) {
      const basePrice = Number(last.c);
      const baseReturn = Number(last.r);
      if (!(basePrice > 0) || !(baseReturn > 0)) return false;
      row = {
        d: today,
        o: currentPrice,
        h: currentPrice,
        l: currentPrice,
        c: currentPrice,
        r: baseReturn * currentPrice / basePrice,
        f: 0,
        p: "partial",
        s: "live_partial",
        t: observedAt.toISOString(),
        live: true,
        liveBasePrice: basePrice,
        liveBaseReturn: baseReturn,
      };
      rows.push(row);
      data.endDate = today;
      return true;
    }

    if (row.p !== "partial" && !row.live) return false;
    const basePrice = Number(row.liveBasePrice || row.c);
    const baseReturn = Number(row.liveBaseReturn || row.r);
    if (!(basePrice > 0) || !(baseReturn > 0)) return false;
    row.liveBasePrice = basePrice;
    row.liveBaseReturn = baseReturn;
    row.h = Math.max(Number(row.h) || currentPrice, currentPrice);
    row.l = Math.min(Number(row.l) || currentPrice, currentPrice);
    row.c = currentPrice;
    row.r = baseReturn * currentPrice / basePrice;
    row.p = "partial";
    row.s = "live_partial";
    row.t = observedAt.toISOString();
    row.live = true;
    data.endDate = today;
    return true;
  }

  function scheduleLiveChartRender() {
    if (liveFeed.chartTimer) return;
    liveFeed.chartTimer = setTimeout(() => {
      liveFeed.chartTimer = null;
      if (document.hidden) return;
      if (document.querySelector(".chart-stage:focus .chart-tooltip:not([hidden]),.ratio-stage:focus .chart-tooltip:not([hidden]),.chart-stage:hover .chart-tooltip:not([hidden]),.ratio-stage:hover .chart-tooltip:not([hidden])")) {
        scheduleLiveChartRender();
        return;
      }
      if (!$("history-chart").hidden) renderChart();
    }, 750);
  }

  function renderWeightedPeerAverages() {
    document.querySelectorAll("[data-peer-average-row]").forEach((averageRow) => {
      const table = averageRow.closest("table");
      if (!table) return;
      ["24h", "7d"].forEach((horizon) => {
        let weightedChange = 0;
        let availableWeight = 0;
        table.querySelectorAll("[data-peer-raw-symbol][data-peer-weight]").forEach((peerRow) => {
          const weight = Number(peerRow.dataset.peerWeight);
          const source = peerRow.querySelector(`[data-peer-change="${horizon}"]`);
          const change = parseFloat(source?.dataset.peerChangeValue);
          if (!(weight > 0) || !Number.isFinite(change)) return;
          weightedChange += weight * change;
          availableWeight += weight;
        });
        const cell = averageRow.querySelector(`[data-peer-change="${horizon}"]`);
        if (!cell || !(availableWeight > 0)) return;
        const change = weightedChange / availableWeight;
        cell.dataset.peerChangeValue = String(change);
        cell.textContent = percent(change, 2);
        cell.className = `peer-change ${change >= 0 ? "positive" : "negative"}`;
      });
    });
  }

  function contextMid(context) {
    const mid = Number(context && typeof context === "object" ? (context.midPx || context.markPx) : context);
    return mid > 0 ? mid : NaN;
  }

  function renderComparison(contexts, now) {
    const peers = [...document.querySelectorAll("[data-comparison]")];
    if (!peers.length) return;
    const move = ctx => +ctx?.prevDayPx > 0 && +ctx.markPx > 0 ? (ctx.markPx / ctx.prevDayPx - 1) * 100 : NaN;
    let basket = 0;
    for (const row of peers) {
      const ctx = contexts[row.dataset.comparison];
      const change = move(ctx);
      const cell = row.querySelector("[data-return]");
      cell.textContent = percent(change, 2);
      cell.className = !Number.isFinite(change) ? "" : change >= 0 ? "positive" : "negative";
      row.querySelector("[data-mark]").textContent = priceMoney(ctx?.markPx);
      row.querySelector("[data-turnover]").textContent = compactMoney(ctx?.dayNtlVlm);
      basket += change * Number(row.dataset.weight);
    }
    const gap = move(contexts[page.dataset.coin]) - basket;
    text("peer-asof", Number.isFinite(basket) ? "· " + liveClockLabel(now) + " UTC" : "· partial data");
    text("peer-move", Number.isFinite(basket) ? "Weighted return " + percent(basket, 2) : "Waiting for all peer prices");
    text("target-gap", Number.isFinite(gap) ? `· ${state.data.symbol} vs peers ${gap > 0 ? "+" : ""}${gap.toFixed(2)} pp` : "");
  }

  function renderPeerPerformance(contexts, now) {
    if (!contexts) return;
    renderComparison(contexts, now);
    let updatedRows = 0;
    document.querySelectorAll("[data-peer-raw-symbol]").forEach((row) => {
      const rawSymbol = String(row.dataset.peerRawSymbol || "");
      const context = contexts[rawSymbol];
      const mid = contextMid(context);
      const previous = Number(context && context.prevDayPx);
      const cell = row.querySelector('[data-peer-change="24h"]');
      if (!cell) return;
      if (!(mid > 0) || !(previous > 0)) {
        delete cell.dataset.peerChangeValue;
        cell.textContent = "—";
        return;
      }
      const change = (mid / previous - 1) * 100;
      cell.dataset.peerChangeValue = String(change);
      cell.textContent = percent(change, 2);
      cell.className = `peer-change ${change >= 0 ? "positive" : "negative"}`;
      updatedRows += 1;
    });
    document.querySelectorAll('[data-peer-average-row] [data-peer-change="24h"]').forEach(cell => cell.textContent = "—");
    renderWeightedPeerAverages();
    const observedAt = now instanceof Date ? now : new Date();
    document.querySelectorAll("[data-peer-live-stamp]").forEach((stamp) => {
      stamp.textContent = updatedRows ? `24h perp changes from Hyperliquid (updated ${liveClockLabel(observedAt)} UTC)` : "24h changes unavailable";
    });
  }

  function computeLivePeerRow(data, contexts, now) {
    const splice = data && data.peerMapping && data.peerMapping.liveSplice;
    const inputs = splice && Array.isArray(splice.inputs) ? splice.inputs : [];
    const baseLevel = Number(splice && splice.baseLevel);
    if (!contexts || !Number.isFinite(baseLevel) || baseLevel <= 0 || inputs.length < 3) return null;
    let activeWeight = 0;
    let weightedReturn = 0;
    let peerCount = 0;
    inputs.forEach((input) => {
      const weight = Number(input.weight);
      const perpReference = Number(input.perp_reference_price);
      const perpMid = contextMid(contexts[input.raw_symbol]);
      if (!(weight > 0) || !(perpReference > 0) || !(perpMid > 0)) return;
      activeWeight += weight;
      weightedReturn += weight * (perpMid / perpReference - 1);
      peerCount += 1;
    });
    if (peerCount < 3 || !(activeWeight > 0)) return null;
    const level = baseLevel * (1 + weightedReturn / activeWeight);
    if (!Number.isFinite(level) || level <= 0) return null;
    const observedAt = now instanceof Date ? now : new Date();
    return {
      d: marketDate.format(observedAt),
      c: level,
      n: peerCount,
      live: true,
      t: observedAt.toISOString(),
    };
  }

  function dateLabel(value, long) {
    if (!value) return "—";
    const date = new Date(`${value}T12:00:00Z`);
    return new Intl.DateTimeFormat("en-US", long
      ? { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }
      : { year: "2-digit", month: "short", day: "numeric", timeZone: "UTC" }
    ).format(date);
  }

  function timestampLabel(value) {
    if (!value) return "unknown cutoff";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return "unknown cutoff";
    return new Intl.DateTimeFormat("en-US", {
      month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
      hour12: false, timeZone: "UTC",
    }).format(parsed);
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function compactMoney(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return "—";
    if (parsed < 1000) return `$${parsed.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
    return `$${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(parsed)}`;
  }

  async function json(url) {
    const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  function updateCopy(data) {
    data.earningsOptions = optionsForDisplay(data.earningsOptions);
    renderFundingForecast(data.fundingForecast);
    renderEarningsOptions(data.earningsOptions);
  }

  function renderFundingForecast(forecast) {
    const asOf = forecast && forecast.asOf;
    text("funding-forecast-asof", asOf ? `As of ${timestampLabel(asOf)} UTC` : "Forecast unavailable");
    [
      ["1d", forecast && forecast.oneDayFundingAprPct],
      ["7d", forecast && forecast.sevenDayFundingAprPct],
    ].forEach(([horizon, value]) => {
      const valueNode = $(`funding-forecast-${horizon}`);
      const directionNode = $(`funding-forecast-${horizon}-direction`);
      const parsed = value == null ? NaN : Number(value);
      if (!Number.isFinite(parsed)) {
        if (valueNode) valueNode.textContent = "—";
        if (directionNode) directionNode.textContent = "Unavailable";
        return;
      }
      const longsPay = parsed > 0;
      const shortsPay = parsed < 0;
      const className = longsPay ? "positive" : shortsPay ? "negative" : "";
      if (valueNode) {
        valueNode.textContent = percent(parsed, 2);
        valueNode.className = className;
      }
      if (directionNode) {
        directionNode.textContent = longsPay ? "Longs pay shorts" : shortsPay ? "Shorts pay longs" : "Flat";
        directionNode.className = className;
      }
    });
  }

  function optionsForDisplay(options, today = new Date()) {
    if (!options || !options.chain) return null;
    const day = Date.parse(today.toISOString().slice(0, 10));
    const days = (expiration) => Math.round((Date.parse(expiration) - day) / 86400000);
    const active = (structures) => (structures || []).filter((play) => days(play.expiration || options.chain.expiration) >= 0)
      .map((play) => ({ ...play, daysToExpiration: days(play.expiration || options.chain.expiration) }));
    if (options.mode === "term_straddles") {
      const structures = active(options.structures);
      return structures.length ? { ...options, structures } : null;
    }
    if (days(options.chain.expiration) < 0) return null;
    return { ...options, chain: { ...options.chain, daysToExpiration: days(options.chain.expiration) },
      historicalAnalysis: options.historicalAnalysis ? { ...options.historicalAnalysis, structures: active(options.historicalAnalysis.structures) } : null };
  }

  function renderEarningsOptions(options) {
    const panel = document.querySelector(".earnings-options-panel");
    if (!panel) return;
    if (!options) {
      panel.hidden = true;
      document.querySelectorAll('.option-key,.distribution-center-controls,a[href="#earnings-options-title"]').forEach(el => el.hidden = true);
      return;
    }
    const termMode = options.mode === "term_straddles";
    const underlier = options.underlierSymbol || options.symbol;
    const history = termMode ? null : options.historicalAnalysis;
    const structures = termMode ? options.structures || [] : history ? history.structures || [] : [];
    const retained = options.refreshStatus?.state === "retained_last_good";
    text("earnings-options-asof", `${retained ? "Retained quote" : "Chain quote"} · ${timestampLabel(options.chain.quoteAt)} UTC${retained ? " · latest refresh unavailable" : ""}`);

    if (termMode) {
      const oneMonth = structures.find((play) => Number(play.targetDays) === 30);
      const threeMonth = structures.find((play) => Number(play.targetDays) === 90);
      text("options-underlier", underlier);
      text("options-term-one", oneMonth ? dateLabel(oneMonth.expiration, true) : "—");
      text("options-term-one-days", oneMonth ? `${oneMonth.daysToExpiration} listed days` : "No qualifying expiry");
      text("options-term-three", threeMonth ? dateLabel(threeMonth.expiration, true) : "—");
      text("options-term-three-days", threeMonth ? `${threeMonth.daysToExpiration} listed days` : "No qualifying expiry");
      text("options-chain-quote-date", options.chain.quoteAt ? dateLabel(options.chain.quoteAt.slice(0, 10), true) : "—");
    } else {
      const timing = String(options.earnings.timing || "").toUpperCase();
      text("options-earnings-date", dateLabel(options.earnings.date, true));
      text("options-earnings-timing", `${timing || "Timing unknown"} · calendar estimate at quote date`);
      text("options-implied-move", `±${number(options.summary.impliedEarningsMovePct, 2)}%`);
      text("options-event-range", `${priceMoney(options.summary.event68Low)} to ${priceMoney(options.summary.event68High)}`);
      text("options-chain-expiry", dateLabel(options.chain.expiration, true));
      text("options-history-count", history ? `${history.primaryWindowEvents} of ${history.availableEvents} events` : "—");
      text("options-history-window", history ? `${history.entryLeadCalendarDays}d before · ${history.postEarningsCalendarDays}d after` : "—");
    }

    const rows = $("historical-structure-rows");
    if (rows && structures.length) {
      const defaultIndex = structures.findIndex((play) => play.structure === "long straddle");
      state.selectedStructureIndex = defaultIndex >= 0 ? defaultIndex : 0;
      rows.innerHTML = structures.map((play, index) => {
        const expiration = play.expiration || options.chain.expiration;
        const expirationLabel = new Intl.DateTimeFormat("en-GB", {
          day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
        }).format(new Date(expiration));
        const strike = Number((play.call || play.put).strike).toLocaleString("en-US", { maximumFractionDigits: 4 });
        const type = play.structure.replace(/^long /, "");
        const contract = termMode ? `${play.targetDays / 30} mo · ${underlier} $${strike}` : `$${strike} ${type}`;
        const impliedVolPct = structureImpliedVolPct(play);
        const metricCells = termMode
          ? `<td><strong>${Number(play.combinedOpenInterest).toLocaleString("en-US")}</strong></td>
             <td><strong>±${number(play.impliedMovePct, 2)}%</strong></td>
             <td><strong>${priceMoney(play.lowerBreakeven)}</strong></td>
             <td><strong>${priceMoney(play.upperBreakeven)}</strong></td>
             <td><strong>${play.daysToExpiration}</strong></td>`
          : `<td><strong>${number(play.trailing12.averageGrossPayoutMultiple, 2)}×</strong></td>
             <td><strong>${number(impliedVolPct, 1)}%</strong></td>`;
        return `<tr data-structure-index="${index}" tabindex="0" aria-selected="${index === state.selectedStructureIndex}">
          <td><input type="radio" name="earnings-structure" tabindex="-1" aria-label="Display ${escapeHtml(play.name)} payout"${index === state.selectedStructureIndex ? " checked" : ""}><strong>${escapeHtml(contract)}</strong></td>
          <td>${expirationLabel}</td>
          <td><strong>${Number(play.combinedVolume).toLocaleString("en-US")}</strong></td>
          ${metricCells}
        </tr>`;
      }).join("");

      const headings = Array.from(rows.closest("table").querySelectorAll("th"), th => th.textContent);
      for (const row of rows.rows) {
        for (const cell of row.cells) cell.dataset.label = headings[cell.cellIndex];
      }

      const selectStructure = (index, reveal = true) => {
        state.selectedStructureIndex = Math.max(0, Math.min(index, structures.length - 1));
        rows.querySelectorAll("tr").forEach((row, rowIndex) => {
          const active = rowIndex === state.selectedStructureIndex;
          row.setAttribute("aria-selected", String(active));
          const radio = row.querySelector('input[type="radio"]');
          if (radio) radio.checked = active;
        });
        renderChart();
        if (reveal) {
          showToday(false);
          revealOptionLevels();
        }
      };
      rows.querySelectorAll("tr").forEach((row) => {
        const index = Number(row.dataset.structureIndex);
        row.addEventListener("click", () => selectStructure(index));
        row.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          selectStructure(index);
        });
      });
      selectStructure(state.selectedStructureIndex, false);
    }
    const note = $("options-method-note");
    if (note && termMode) {
      note.textContent = "Each straddle pairs a call and a put at the same strike and expiry. Volume and open interest combine both legs.";
    } else if (note && history) {
      note.textContent = "Average payout compares the simulated value at expiry with the premium in the dated snapshot. The replay uses past earnings moves and does not reconstruct historical option prices.";
    }
  }

  function cutoffForRange(data) {
    if (state.range === "MAX") {
      const first = [data.spotStart, data.perpStart].filter(Boolean).sort()[0];
      return new Date(`${first}T00:00:00Z`);
    }
    const last = new Date(`${data.endDate}T00:00:00Z`);
    if (state.range === "YTD") return new Date(Date.UTC(last.getUTCFullYear(), 0, 1));
    const months = state.range === "3M" ? 3 : 6;
    last.setUTCMonth(last.getUTCMonth() - months);
    return last;
  }

  function visibleSeries(data, key) {
    const cutoff = cutoffForRange(data).getTime();
    return data[key].filter((row) => new Date(`${row.d}T00:00:00Z`).getTime() >= cutoff);
  }

  function rebasePeerSeriesToSpot(peerRows, spotRows) {
    // Anchor the peer basket to spot at the FIRST shared date of the visible
    // range: both lines start at the same level and relative performance
    // accumulates left to right, instead of only converging at the newest bar.
    if (!peerRows.length || !spotRows.length) return peerRows;
    const spotByDate = new Map(spotRows.map((row) => [row.d, row]));
    const anchorPeer = peerRows.find((row) => spotByDate.has(row.d));
    if (!anchorPeer) return peerRows;
    const anchorSpot = spotByDate.get(anchorPeer.d);
    const peerLevel = Number(anchorPeer.c);
    const spotLevel = Number(anchorSpot.c);
    if (!(peerLevel > 0) || !(spotLevel > 0)) return peerRows;
    const scale = spotLevel / peerLevel;
    return peerRows.map((row) => ({ ...row, c: Number(row.c) * scale, viewScale: scale, viewAnchor: anchorPeer.d }));
  }

  function svgNode(name, attributes) {
    const node = document.createElementNS(NS, name);
    Object.entries(attributes || {}).forEach(([key, value]) => node.setAttribute(key, value));
    return node;
  }

  function revealOptionLevels() {
    const viewport = $("market-chart-stage").parentElement;
    viewport.dataset.optionSelected = "true";
    viewport.scrollLeft = viewport.scrollWidth - viewport.clientWidth;
  }

  // Keep all prices at their true height. Only the captions move when levels crowd together.
  function labelOptionLevels(svg, levels, x, top, bottom) {
    levels.sort((a, b) => a.py - b.py);
    let cursor = top;
    for (const level of levels) {
      level.half = level.detail ? 23 : 18;
      level.cy = Math.max(level.py, cursor + level.half);
      cursor = level.cy + level.half;
    }
    cursor = bottom;
    for (const level of levels.slice().reverse()) {
      level.cy = Math.min(level.cy, cursor - level.half);
      cursor = level.cy - level.half;
    }
    for (const { py, cy, kind, caption, detail, value } of levels) {
      const group = svgNode("g", { class: `option-caption ${kind}` });
      group.appendChild(svgNode("path", { d: `M${x},${py} L${x + 18},${cy} h8` }));
      const label = svgNode("text", { x: x + 32, y: cy + (detail ? -4 : 5),
        class: detail ? "options-price-label" : "options-level-label" });
      label.textContent = `${caption} ${priceMoney(value)}`;
      group.appendChild(label);
      if (detail) {
        const multiple = svgNode("text", { x: x + 32, y: cy + 14, class: "options-multiple" });
        multiple.textContent = detail;
        group.appendChild(multiple);
      }
      svg.appendChild(group);
    }
  }

  function renderChart() {
    const data = state.data;
    const spotDisplay = data && data.spotDisplay || {};
    const isReturnProxy = spotDisplay.mode === "return_proxy_on_matching_perp_scale";
    const spotCloseLabel = isReturnProxy
      ? `${data.spotReferenceSymbol} return proxy · ${data.symbol} points`
      : "Spot total-return close";
    const peerCloseLabel = isReturnProxy
      ? `Peer return basket · ${data.symbol} points`
      : "Peer spot-return basket";
    const stage = $("market-chart-stage");
    if (!data || !stage) return;
    const options = data.earningsOptions || null;
    const termMode = Boolean(options && options.mode === "term_straddles");
    const structures = options
      ? termMode
        ? options.structures || []
        : options.historicalAnalysis
          ? options.historicalAnalysis.structures || []
          : []
      : [];
    const selectedStructure = structures[state.selectedStructureIndex] || structures[0] || null;
    if (selectedStructure) text("selected-structure-label", `${selectedStructure.name} · chart levels scaled to ${state.distributionCenter}`);
    const activeFan = options
      ? termMode
        ? selectedStructure ? selectedStructure.fan || [] : []
        : options.fan || []
      : [];
    const expirationDate = options
      ? termMode
        ? selectedStructure && selectedStructure.expiration
        : options.chain.expiration
      : null;
    const earningsDate = options && !termMode ? options.earnings.date : null;
    const spotRows = visibleSeries(data, "spot");
    const perpRows = visibleSeries(data, "perp");
    let peerRows = Array.isArray(data.peer) ? visibleSeries(data, "peer") : [];
    if (state.livePeerRow) {
      const cutoff = cutoffForRange(data).getTime();
      const liveTime = new Date(`${state.livePeerRow.d}T00:00:00Z`).getTime();
      if (liveTime >= cutoff) {
        peerRows = peerRows.filter((row) => row.d !== state.livePeerRow.d);
        peerRows.push(state.livePeerRow);
        peerRows.sort((left, right) => left.d.localeCompare(right.d));
      }
    }
    peerRows = rebasePeerSeriesToSpot(peerRows, spotRows);
    const spotByDate = new Map(spotRows.map((row) => [row.d, row]));
    const perpByDate = new Map(perpRows.map((row) => [row.d, row]));
    const peerByDate = new Map(peerRows.map((row) => [row.d, row]));
    const dates = [...new Set([...spotByDate.keys(), ...perpByDate.keys(), ...peerByDate.keys()])].sort();
    const timelineRows = dates.map((date) => ({ d: date, spot: spotByDate.get(date), perp: perpByDate.get(date), peer: peerByDate.get(date) }));
    state.rows = timelineRows;
    state.focusIndex = timelineRows.length - 1;

    if (!timelineRows.length) {
      stage.innerHTML = '<div class="chart-error">No observations in this window.</div>';
      return;
    }

    const width = 1280;
    const height = 590;
    const margin = { top: 40, right: options ? 260 : 76, bottom: 50, left: priceMoney(spotRows.at(-1)?.c).length >= 10 ? 126 : 98 };
    const plotWidth = width - margin.left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;
    const startMs = new Date(`${dates[0]}T00:00:00Z`).getTime();
    const historicalEndMs = new Date(`${dates[dates.length - 1]}T00:00:00Z`).getTime();
    const optionsEndMs = expirationDate ? new Date(`${expirationDate}T00:00:00Z`).getTime() : historicalEndMs;
    const endMs = Math.max(historicalEndMs, optionsEndMs);
    const span = Math.max(endMs - startMs, 86400000);
    const x = (date) => margin.left + (new Date(`${date}T00:00:00Z`).getTime() - startMs) / span * plotWidth;
    const values = spotRows.map((row) => row.c);
    // An independent reference marker keeps cash history and the return ratio intact.
    const oracle = latestQuote && Number(latestQuote.oraclePx);
    const lastCandle = perpRows.at(-1);
    const showOracle = lastCandle?.live && Number.isFinite(oracle) && oracle > 0;
    $("oracle-key").hidden = !showOracle;
    if (showOracle) values.push(oracle);
    perpRows.forEach((row) => values.push(row.l, row.h));
    peerRows.forEach((row) => values.push(row.c));
    const lastSpotLevel = Number(spotRows[spotRows.length - 1].c);
    const lastPerpLevel = Number(perpRows[perpRows.length - 1].c);
    const distributionCenterLevel = state.distributionCenter === "perp" ? lastPerpLevel : lastSpotLevel;
    const optionUnderlying = options ? Number(options.chain.underlyingPrice) : NaN;
    const optionLevel = (price) => distributionCenterLevel * Number(price) / optionUnderlying;
    if (options && Number.isFinite(optionUnderlying) && optionUnderlying > 0) {
      activeFan.forEach((row) => {
        if (row.earningsPrice != null) values.push(optionLevel(row.earningsPrice));
        values.push(optionLevel(row.expirationPrice));
      });
      if (selectedStructure) {
        if (selectedStructure.call) values.push(optionLevel(selectedStructure.call.strike));
        if (selectedStructure.put) values.push(optionLevel(selectedStructure.put.strike));
        if (selectedStructure.upperBreakeven != null) values.push(optionLevel(selectedStructure.upperBreakeven));
        if (selectedStructure.lowerBreakeven != null) values.push(optionLevel(selectedStructure.lowerBreakeven));
      }
    }
    const { low, high } = priceDomainForValues(values);
    const y = (value) => margin.top + (high - Number(value)) / (high - low) * plotHeight;

    stage.innerHTML = "";
    const svg = svgNode("svg", {
      viewBox: `0 0 ${width} ${height}`,
      role: "img",
      "aria-label": `${data.symbol} ${isReturnProxy ? data.spotReferenceSymbol + " total-return proxy expressed on the " + data.symbol + " perp price scale" : "terminal-anchored spot total-return price line"} and funding-inclusive perpetual total-return price candlesticks${peerRows.length ? ", plus the weighted peer spot-return history anchored to the target at the latest shared observation and extended by live Hyperliquid perp mids" : ""}${expirationDate ? ", plus a listed-options implied probability fan centered on " + state.distributionCenter + " through " + expirationDate : ""}${selectedStructure ? ", with " + selectedStructure.name + " payout zones and breakevens" : ""}`,
    });

    for (let index = 0; index < 6; index += 1) {
      const value = high - (high - low) * index / 5;
      const py = y(value);
      svg.appendChild(svgNode("line", { x1: margin.left, y1: py, x2: width - margin.right, y2: py, class: "market-grid" }));
      const label = svgNode("text", { x: margin.left - 10, y: py + 4, class: "market-axis", "text-anchor": "end" });
      label.textContent = priceMoney(value);
      svg.appendChild(label);
    }

    const optionOverlay = svgNode("g", { class: "option-overlay" });
    if (options && Number.isFinite(optionUnderlying) && optionUnderlying > 0) {
      const fanByProbability = new Map(activeFan.map((row) => [Number(row.probability), row]));
      const lower = fanByProbability.get(.16);
      const upper = fanByProbability.get(.84);
      const fanStartDate = dates[dates.length - 1];
      const fanStartX = x(fanStartDate);
      const eventX = earningsDate ? x(earningsDate) : fanStartX;
      const expiryX = x(expirationDate);

      if (selectedStructure) {
        const futureWidth = Math.max(expiryX - eventX, 0);
        const hasUpper = selectedStructure.upperBreakeven != null;
        const hasLower = selectedStructure.lowerBreakeven != null;
        const upperBreakevenY = hasUpper ? y(optionLevel(selectedStructure.upperBreakeven)) : null;
        const lowerBreakevenY = hasLower ? y(optionLevel(selectedStructure.lowerBreakeven)) : null;
        if (hasUpper) {
          svg.appendChild(svgNode("rect", { x: eventX, y: margin.top, width: futureWidth, height: Math.max(upperBreakevenY - margin.top, 0), class: "options-profit-zone" }));
        }
        if (hasUpper && hasLower) {
          svg.appendChild(svgNode("rect", { x: eventX, y: upperBreakevenY, width: futureWidth, height: Math.max(lowerBreakevenY - upperBreakevenY, 0), class: "options-loss-zone" }));
          svg.appendChild(svgNode("rect", { x: eventX, y: lowerBreakevenY, width: futureWidth, height: Math.max(height - margin.bottom - lowerBreakevenY, 0), class: "options-profit-zone" }));
        } else if (hasUpper) {
          svg.appendChild(svgNode("rect", { x: eventX, y: upperBreakevenY, width: futureWidth, height: Math.max(height - margin.bottom - upperBreakevenY, 0), class: "options-loss-zone" }));
        } else if (hasLower) {
          svg.appendChild(svgNode("rect", { x: eventX, y: margin.top, width: futureWidth, height: Math.max(lowerBreakevenY - margin.top, 0), class: "options-loss-zone" }));
          svg.appendChild(svgNode("rect", { x: eventX, y: lowerBreakevenY, width: futureWidth, height: Math.max(height - margin.bottom - lowerBreakevenY, 0), class: "options-profit-zone" }));
        }
      }

      if (lower && upper) {
        const band = termMode
          ? [
              `M${fanStartX},${y(distributionCenterLevel)}`,
              `L${expiryX},${y(optionLevel(upper.expirationPrice))}`,
              `L${expiryX},${y(optionLevel(lower.expirationPrice))}`,
              "Z",
            ]
          : [
              `M${fanStartX},${y(distributionCenterLevel)}`,
              `L${eventX},${y(optionLevel(upper.earningsPrice))}`,
              `L${expiryX},${y(optionLevel(upper.expirationPrice))}`,
              `L${expiryX},${y(optionLevel(lower.expirationPrice))}`,
              `L${eventX},${y(optionLevel(lower.earningsPrice))}`,
              "Z",
            ];
        svg.appendChild(svgNode("path", { d: band.join(" "), class: "options-fan-band" }));
      }
      [.10, .25, .50, .75, .90].forEach((probability) => {
        const row = fanByProbability.get(probability);
        if (!row) return;
        const path = termMode
          ? [
              `M${fanStartX},${y(distributionCenterLevel)}`,
              `L${expiryX},${y(optionLevel(row.expirationPrice))}`,
            ]
          : [
              `M${fanStartX},${y(distributionCenterLevel)}`,
              `L${eventX},${y(optionLevel(row.earningsPrice))}`,
              `L${expiryX},${y(optionLevel(row.expirationPrice))}`,
            ];
        svg.appendChild(svgNode("path", { d: path.join(" "), class: probability === .5 ? "options-fan-line median" : "options-fan-line" }));
      });

      const captions = [];
      if (selectedStructure) {
        // Reference levels must remain visible even when expiry is one day after earnings.
        const startX = Math.min(fanStartX, expiryX - 185);
        const addLevel = (price, caption, kind) => {
          if (price == null) return;
          const value = optionLevel(price);
          const py = y(value);
          optionOverlay.appendChild(svgNode("line", {
            x1: startX, y1: py, x2: expiryX, y2: py, class: `options-${kind}-line`,
          }));
          captions.push({ py, value, caption, kind });
        };
        addLevel(selectedStructure.lowerBreakeven, "Lower BE", "breakeven");
        addLevel(selectedStructure.upperBreakeven, "Upper BE", "breakeven");
        const strikes = new Set([selectedStructure.put, selectedStructure.call].filter(Boolean).map(leg => Number(leg.strike)));
        strikes.forEach(price => addLevel(price, "Strike", "strike"));
      }

      if (earningsDate) {
        svg.appendChild(svgNode("line", { x1: eventX, y1: margin.top, x2: eventX, y2: height - margin.bottom, class: "options-event-line" }));
        const earningsLabel = svgNode("text", { x: Math.min(eventX, expiryX - 130), y: margin.top - 12, class: "options-event-label", "text-anchor": "middle" });
        earningsLabel.textContent = `EARNINGS · ${dateLabel(earningsDate, false).toUpperCase()} · ${String(options.earnings.timing || "").toUpperCase()}`;
        svg.appendChild(earningsLabel);
      }
      svg.appendChild(svgNode("line", { x1: expiryX, y1: margin.top, x2: expiryX, y2: height - margin.bottom, class: "options-expiry-line" }));
      [[.90, "90th"], [.50, "median"], [.10, "10th"]].forEach(([probability, labelText]) => {
        const row = fanByProbability.get(probability);
        if (!row) return;
        const price = Number(row.expirationPrice);
        const payoff = selectedStructure
          ? (selectedStructure.put ? Math.max(Number(selectedStructure.put.strike) - price, 0) : 0) + (selectedStructure.call ? Math.max(price - Number(selectedStructure.call.strike), 0) : 0)
          : 0;
        const grossMultiple = selectedStructure ? payoff / Number(selectedStructure.debitAsk) : NaN;
        const profitable = Number.isFinite(grossMultiple) && grossMultiple > 1;
        const value = optionLevel(price);
        captions.push({
          py: y(value), value, caption: labelText,
          kind: profitable ? "profitable" : "percentile",
          detail: Number.isFinite(grossMultiple) ? `${number(grossMultiple, 2)}× payout` : "",
        });
      });
      const scaleLabel = svgNode("text", { x: expiryX + 32, y: margin.top - 12, class: "options-scale-label" });
      scaleLabel.textContent = `SCALED TO ${state.distributionCenter.toUpperCase()}`;
      optionOverlay.appendChild(scaleLabel);
      labelOptionLevels(optionOverlay, captions, expiryX, margin.top, height - margin.bottom);
    }

    const line = spotRows.map((row, index) => `${index ? "L" : "M"}${x(row.d).toFixed(2)},${y(row.c).toFixed(2)}`).join(" ");
    if (line) svg.appendChild(svgNode("path", { d: line, class: "market-spot" }));
    const peerLine = peerRows.map((row, index) => `${index ? "L" : "M"}${x(row.d).toFixed(2)},${y(row.c).toFixed(2)}`).join(" ");
    if (peerLine) svg.appendChild(svgNode("path", { d: peerLine, class: "market-peer" }));
    const livePeer = peerRows.length && peerRows[peerRows.length - 1].live ? peerRows[peerRows.length - 1] : null;
    if (livePeer) svg.appendChild(svgNode("circle", { cx: x(livePeer.d), cy: y(livePeer.c), r: 4.2, class: "market-peer-live" }));

    if (showOracle) {
      const point = svgNode("circle", { cx:x(lastCandle.d), cy:y(oracle), r:6, class:"market-oracle" });
      const title = svgNode("title", {});
      title.textContent = "Oracle reference " + priceMoney(oracle);
      point.appendChild(title);
      svg.appendChild(point);
    }
    const candleWidth = candleWidthForRows(perpRows, x, plotWidth);
    perpRows.forEach((row) => {
      const px = x(row.d);
      const groupClass = row.p === "partial" ? "market-partial" : row.p === "hourly" ? "market-proxy" : "market-exact";
      const group = svgNode("g", { class: groupClass });
      group.appendChild(svgNode("line", { x1: px, y1: y(row.h), x2: px, y2: y(row.l), class: "market-wick" }));
      const top = Math.min(y(row.o), y(row.c));
      const bodyHeight = Math.max(Math.abs(y(row.o) - y(row.c)), 1.4);
      group.appendChild(svgNode("rect", {
        x: px - candleWidth / 2,
        y: top,
        width: candleWidth,
        height: bodyHeight,
        class: row.c >= row.o ? "market-body-up" : "market-body-down",
      }));
      svg.appendChild(group);
    });

    if (options) svg.appendChild(optionOverlay);
    const labelCount = 5;
    for (let index = 0; index < labelCount; index += 1) {
      const labelMs = startMs + span * index / (labelCount - 1);
      const labelDate = new Date(labelMs).toISOString().slice(0, 10);
      const label = svgNode("text", {
        x: margin.left + plotWidth * index / (labelCount - 1),
        y: height - 18,
        class: "market-axis",
        "text-anchor": index === 0 ? "start" : index === labelCount - 1 ? "end" : "middle",
      });
      label.textContent = dateLabel(labelDate, false);
      svg.appendChild(label);
    }

    const crosshair = svgNode("line", { y1: margin.top, y2: height - margin.bottom, class: "market-crosshair" });
    const focusDot = svgNode("circle", { r: 4.5, class: "market-focus-dot" });
    crosshair.setAttribute("visibility", "hidden");
    focusDot.setAttribute("visibility", "hidden");
    svg.appendChild(crosshair);
    svg.appendChild(focusDot);
    stage.appendChild(svg);
    const tooltip = document.createElement("div");
    tooltip.id = "market-tooltip";
    tooltip.className = "chart-tooltip";
    tooltip.hidden = true;
    stage.appendChild(tooltip);

    function focusAt(index, pointerX, pointerY) {
      const bounded = Math.max(0, Math.min(index, timelineRows.length - 1));
      state.focusIndex = bounded;
      const row = timelineRows[bounded];
      const spot = row.spot;
      const perp = row.perp;
      const peer = row.peer;
      const focusValue = spot ? spot.c : perp ? perp.c : peer.c;
      const px = x(row.d);
      crosshair.setAttribute("x1", px);
      crosshair.setAttribute("x2", px);
      crosshair.setAttribute("visibility", "visible");
      focusDot.setAttribute("class", spot ? "market-focus-dot" : "market-focus-dot perp-only");
      focusDot.setAttribute("cx", px);
      focusDot.setAttribute("cy", y(focusValue));
      focusDot.setAttribute("visibility", "visible");
      const precision = !perp
        ? ""
        : perp.p === "partial"
        ? (perp.live
          ? `Perpetual mid or mark through ${timestampLabel(perp.t)} UTC; unfinalized funding excluded`
          : `Partial session through ${timestampLabel(perp.t)} UTC`)
        : perp.p === "exact"
        ? "Exact 09:30–16:00 from 30-minute bars"
        : "Hourly proxy: 09:00 open; exact 16:00 close";
      const spotPrecision = spot && spot.t
        ? `Spot ${spot.s === "live_partial" ? "live through" : "observed through"} ${timestampLabel(spot.t)} UTC`
        : "";
      const priorSpot = !spot && spotRows.findLast(point => point.d < row.d);
      tooltip.innerHTML = [
        `<div class="tooltip-date">${dateLabel(row.d, true).toUpperCase()}</div>`,
        spot ? `<div class="tooltip-row spot"><span>${escapeHtml(spotCloseLabel)}</span><strong>${priceMoney(spot.c)}</strong></div>` :
          priorSpot ? `<div class="tooltip-row spot"><span>Last spot · ${dateLabel(priorSpot.d, true)}</span><strong>${priceMoney(priorSpot.c)}</strong></div>` : "",
        showOracle && perp === lastCandle ? `<div class="tooltip-row"><span>Oracle reference</span><strong>${priceMoney(oracle)}</strong></div>` : "",
        spotPrecision ? `<p class="tooltip-precision">${spotPrecision}</p>` : "",
        peer ? `<div class="tooltip-row peer"><span>${peer.live ? "Live Hyperliquid peer basket" : escapeHtml(peerCloseLabel)}</span><strong>${priceMoney(peer.c)}</strong></div>` : "",
        peer && peer.viewAnchor ? `<p class="tooltip-precision">Peer basket anchored to ${data.symbol} on ${dateLabel(peer.viewAnchor, true)}</p>` : "",
        perp ? `<div class="tooltip-row"><span>Perp total-return O / C</span><strong>${priceMoney(perp.o)} / ${priceMoney(perp.c)}</strong></div>` : '<div class="tooltip-row"><span>Perp</span><strong>Not listed</strong></div>',
        perp ? `<div class="tooltip-row"><span>Perp total-return H / L</span><strong>${priceMoney(perp.h)} / ${priceMoney(perp.l)}</strong></div>` : "",
        perp ? `<div class="tooltip-row"><span>${perp.p === "partial" ? "Funding observed" : "Funding to close"}</span><strong>${perp.live ? "Pending" : percent(perp.f * 100, 3)}</strong></div>` : "",
        precision ? `<p class="tooltip-precision">${precision}</p>` : "",
      ].join("");
      tooltip.hidden = false;
      const stageRect = stage.getBoundingClientRect();
      const cssX = pointerX == null ? px / width * stageRect.width : pointerX;
      const cssY = pointerY == null ? y(focusValue) / height * stageRect.height : pointerY;
      const viewport = stage.parentElement;
      if (pointerX == null && (cssX < viewport.scrollLeft || cssX > viewport.scrollLeft + viewport.clientWidth)) {
        viewport.scrollLeft = cssX - viewport.clientWidth / 2;
      }
      const left = viewport.scrollLeft;
      tooltip.style.left = `${Math.min(Math.max(cssX + 14, left + 4), left + viewport.clientWidth - tooltip.offsetWidth - 4)}px`;
      tooltip.style.top = `${Math.min(Math.max(cssY - 78, 8), stageRect.height - tooltip.offsetHeight - 8)}px`;
      text("chart-live", `${row.d}. ${spot ? `${spotCloseLabel} ${priceMoney(spot.c)}.` : priorSpot ? `Last spot ${priorSpot.d} at ${priceMoney(priorSpot.c)}.` : "Spot unavailable."}${peer ? ` ${peer.live ? "Live TradeXYZ" : peerCloseLabel} level ${priceMoney(peer.c)}.` : ""}${perp ? ` Perp total-return open ${priceMoney(perp.o)}, high ${priceMoney(perp.h)}, low ${priceMoney(perp.l)}, close ${priceMoney(perp.c)}.` : " Perp not yet available."}`);
    }

    const hideTooltip = () => {
      tooltip.hidden = true;
      crosshair.setAttribute("visibility", "hidden");
      focusDot.setAttribute("visibility", "hidden");
    };
    svg.addEventListener("pointermove", (event) => {
      const rect = svg.getBoundingClientRect();
      const svgX = (event.clientX - rect.left) / rect.width * width;
      if (options && svgX > x(dates.at(-1)) + 5) return hideTooltip();
      const timestamp = startMs + (svgX - margin.left) / plotWidth * span;
      let nearest = 0;
      let distance = Infinity;
      timelineRows.forEach((row, index) => {
        const current = Math.abs(new Date(`${row.d}T00:00:00Z`).getTime() - timestamp);
        if (current < distance) { nearest = index; distance = current; }
      });
      focusAt(nearest, event.clientX - rect.left, event.clientY - rect.top);
    });
    svg.addEventListener("pointerleave", hideTooltip);
    stage.onkeydown = (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? timelineRows.length - 1 : state.focusIndex + (event.key === "ArrowRight" ? 1 : -1);
      focusAt(next);
    };
    if (window.matchMedia("(max-width: 980px)").matches) {
      window.requestAnimationFrame(() => {
        const scroller = stage.closest(".chart-scroll");
        if (scroller && scroller.dataset.scrollWindow !== state.range) {
          const lastX = x(dates[dates.length - 1]) / width * scroller.scrollWidth;
          if (scroller.dataset.optionSelected) revealOptionLevels();
          else scroller.scrollLeft = Math.max(0, lastX - scroller.clientWidth * .75);
          scroller.dataset.scrollWindow = state.range;
        }
      });
    }
  }

  function renderRatioChart() {
    const data = state.data;
    const stage = $("ratio-chart-stage");
    if (!data || !stage) return;
    // Select the range from the last published close, independent of the live quote.
    const closed = { ...data, endDate: data.perp.findLast(row => row.s === "complete")?.d || data.endDate };
    const spotRows = visibleSeries(closed, "spot");
    const perpRows = visibleSeries(closed, "perp");
    // The perpetual trades 7 days a week. A stale cash close would turn an
    // overnight or weekend market move into an artificial divergence.
    const completed = row => row.s === "complete" && !row.live && row.p !== "partial"
      && row.d >= data.anchorDate && Number.isFinite(row.r) && row.r > 0;
    const spotReturns = new Map(spotRows.filter(completed).map(row => [row.d, row.r]));
    const ratioRows = perpRows.filter(row => completed(row) && spotReturns.has(row.d))
      .map(row => ({ d: row.d, ratio: row.r / spotReturns.get(row.d) }));
    state.ratioRows = ratioRows;
    state.ratioFocusIndex = ratioRows.length - 1;

    if (!ratioRows.length) {
      stage.innerHTML = '<div class="chart-error">No anchored spot and swap observations in this window.</div>';
      text("ratio-latest", "—");
      text("ratio-through", "");
      return;
    }

    const width = 1280;
    const height = 250;
    const margin = { top: 18, right: 76, bottom: 40, left: 98 };
    const plotWidth = width - margin.left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;
    const startMs = new Date(`${ratioRows[0].d}T00:00:00Z`).getTime();
    const endMs = new Date(`${ratioRows[ratioRows.length - 1].d}T00:00:00Z`).getTime();
    const span = Math.max(endMs - startMs, 86400000);
    const x = (date) => margin.left + (new Date(`${date}T00:00:00Z`).getTime() - startMs) / span * plotWidth;
    const extent = Math.max(...ratioRows.map((row) => Math.abs(row.ratio - 1)), .005) * 1.12;
    const low = 1 - extent;
    const high = 1 + extent;
    const y = (value) => margin.top + (high - Number(value)) / (high - low) * plotHeight;
    const baselineY = y(1);

    stage.innerHTML = "";
    const svg = svgNode("svg", {
      viewBox: `0 0 ${width} ${height}`,
      role: "img",
      "aria-label": `${data.symbol} perp long divided by spot long total-return ratio from ${ratioRows[0].d} through ${ratioRows[ratioRows.length - 1].d}`,
    });

    for (let index = 0; index < 5; index += 1) {
      const value = high - (high - low) * index / 4;
      const py = y(value);
      if (index !== 2) svg.appendChild(svgNode("line", { x1: margin.left, y1: py, x2: width - margin.right, y2: py, class: "market-grid" }));
      const label = svgNode("text", { x: width - margin.right + 10, y: py + 4, class: "market-axis" });
      label.textContent = `${number(value, 3)}×`;
      svg.appendChild(label);
    }
    svg.appendChild(svgNode("line", { x1: margin.left, y1: baselineY, x2: width - margin.right, y2: baselineY, class: "ratio-baseline" }));

    const line = ratioRows.map((row, index) => `${index ? "L" : "M"}${x(row.d).toFixed(2)},${y(row.ratio).toFixed(2)}`).join(" ");
    const area = `${line} L${x(ratioRows[ratioRows.length - 1].d).toFixed(2)},${baselineY.toFixed(2)} L${x(ratioRows[0].d).toFixed(2)},${baselineY.toFixed(2)} Z`;
    svg.appendChild(svgNode("path", { d: area, class: "ratio-area" }));
    svg.appendChild(svgNode("path", { d: line, class: "ratio-line" }));

    const labelCount = Math.min(5,ratioRows.length);
    for (let index = 0; index < labelCount; index += 1) {
      const rowIndex = Math.round((ratioRows.length - 1) * index / Math.max(1, labelCount - 1));
      const row = ratioRows[rowIndex];
      const label = svgNode("text", {
        x: x(row.d),
        y: height - 13,
        class: "market-axis",
        "text-anchor": index === 0 ? "start" : index === labelCount - 1 ? "end" : "middle",
      });
      label.textContent = dateLabel(row.d, false);
      svg.appendChild(label);
    }

    const crosshair = svgNode("line", { y1: margin.top, y2: height - margin.bottom, class: "ratio-crosshair", visibility: "hidden" });
    const focusDot = svgNode("circle", { r: 4.5, class: "ratio-focus-dot", visibility: "hidden" });
    svg.appendChild(crosshair);
    svg.appendChild(focusDot);
    stage.appendChild(svg);
    const tooltip = document.createElement("div");
    tooltip.id = "ratio-tooltip";
    tooltip.className = "chart-tooltip ratio-tooltip";
    tooltip.hidden = true;
    stage.appendChild(tooltip);

    const latest = ratioRows[ratioRows.length - 1];
    const latestNode = $("ratio-latest");
    if (latestNode) {
      latestNode.textContent = `${number(latest.ratio, 4)}× · ${percent((latest.ratio - 1) * 100, 2)}`;
      text("ratio-through", `${dateLabel(data.anchorDate, false)} – ${dateLabel(latest.d, false)}`);
      latestNode.classList.toggle("positive", latest.ratio >= 1);
      latestNode.classList.toggle("negative", latest.ratio < 1);
    }

    function focusAt(index, pointerX, pointerY) {
      const bounded = Math.max(0, Math.min(index, ratioRows.length - 1));
      state.ratioFocusIndex = bounded;
      const row = ratioRows[bounded];
      const px = x(row.d);
      const py = y(row.ratio);
      crosshair.setAttribute("x1", px);
      crosshair.setAttribute("x2", px);
      crosshair.setAttribute("visibility", "visible");
      focusDot.setAttribute("cx", px);
      focusDot.setAttribute("cy", py);
      focusDot.setAttribute("visibility", "visible");
      tooltip.innerHTML = [
        `<div class="tooltip-date">${dateLabel(row.d, true).toUpperCase()}</div>`,
        `<div class="tooltip-row"><span>Perp / spot</span><strong>${number(row.ratio, 4)}×</strong></div>`,
        `<div class="tooltip-row"><span>Since anchor</span><strong>${percent((row.ratio - 1) * 100, 2)}</strong></div>`,
      ].join("");
      tooltip.hidden = false;
      const stageRect = stage.getBoundingClientRect();
      const cssX = pointerX == null ? px / width * stageRect.width : pointerX;
      const cssY = pointerY == null ? py / height * stageRect.height : pointerY;
      const viewport = stage.parentElement;
      if (pointerX == null && (cssX < viewport.scrollLeft || cssX > viewport.scrollLeft + viewport.clientWidth)) {
        viewport.scrollLeft = cssX - viewport.clientWidth / 2;
      }
      const left = viewport.scrollLeft;
      tooltip.style.left = `${Math.min(Math.max(cssX + 14, left + 4), left + viewport.clientWidth - tooltip.offsetWidth - 4)}px`;
      tooltip.style.top = `${Math.min(Math.max(cssY - 58, 8), stageRect.height - tooltip.offsetHeight - 8)}px`;
      text("ratio-live", `${row.d}. Perp long divided by spot long is ${number(row.ratio, 4)}. Perp cumulative return versus spot is ${percent((row.ratio - 1) * 100, 2)}.`);
    }

    svg.addEventListener("pointermove", (event) => {
      const rect = svg.getBoundingClientRect();
      const svgX = (event.clientX - rect.left) / rect.width * width;
      const timestamp = startMs + (svgX - margin.left) / plotWidth * span;
      let nearest = 0;
      let distance = Infinity;
      ratioRows.forEach((row, index) => {
        const current = Math.abs(new Date(`${row.d}T00:00:00Z`).getTime() - timestamp);
        if (current < distance) { nearest = index; distance = current; }
      });
      focusAt(nearest, event.clientX - rect.left, event.clientY - rect.top);
    });
    svg.addEventListener("pointerleave", () => {
      tooltip.hidden = true;
      crosshair.setAttribute("visibility", "hidden");
      focusDot.setAttribute("visibility", "hidden");
    });
    stage.onkeydown = (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? ratioRows.length - 1 : state.ratioFocusIndex + (event.key === "ArrowRight" ? 1 : -1);
      focusAt(next);
    };
    if (window.matchMedia("(max-width: 980px)").matches) {
      window.requestAnimationFrame(() => {
        const scroller = stage.closest(".chart-scroll");
        if (scroller && scroller.dataset.scrollWindow !== state.range) {
          scroller.scrollLeft = scroller.scrollWidth - scroller.clientWidth;
          scroller.dataset.scrollWindow = state.range;
        }
      });
    }
  }

  function renderAllCharts() {
    renderChart();
    renderRatioChart();
  }

  function priceMoney(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return "—";
    const digits = parsed >= 100 ? 2 : parsed >= 1 ? 3 : 5;
    return `$${parsed.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: digits })}`;
  }

  function showToday(active) {
    $("today").setAttribute("aria-pressed", String(active));
    $("history-chart").hidden = active;
    $("intraday").hidden = !active;
    $("chart-title").textContent = `${page.dataset.coin.split(":").pop()} ${active ? "perpetual trades" : "total returns"}`;
    document.querySelector(".legend-details").hidden = active;
    document.querySelectorAll("[data-range]").forEach(btn => btn.setAttribute("aria-pressed", String(!active && btn.dataset.range === state.range)));
    if (active) window.dispatchEvent(new Event("markets:intraday"));
  }

  function wireRanges() {
    $("today").addEventListener("click", () => showToday(true));
    document.querySelectorAll("[data-range]").forEach((button) => {
      button.addEventListener("click", () => {
        state.range = button.dataset.range;
        showToday(false);
        renderAllCharts();
      });
    });
  }

  function wireDistributionCenter() {
    document.querySelectorAll("[data-distribution-center]").forEach((button) => {
      button.addEventListener("click", () => {
        const center = button.dataset.distributionCenter;
        if (center !== "spot" && center !== "perp") return;
        state.distributionCenter = center;
        revealOptionLevels();
        document.querySelectorAll("[data-distribution-center]").forEach((item) => {
          item.setAttribute("aria-pressed", String(item === button));
        });
        renderChart();
      });
    });
  }

  // The quote header and both charts share a single connection and snapshot cycle.
  let latestQuote, latestContexts;
  function applyQuote() {
    if (state.data && latestQuote && upsertLivePerpCandle(state.data, contextMid(latestQuote), new Date())) {
      scheduleLiveChartRender();
    }
  }
  function applyContexts() {
    if (!latestContexts || !state.data) return;
    renderPeerPerformance(latestContexts, new Date());
    const now = new Date();
    state.livePeerRow = canExtendHistory(state.data, marketDate.format(now))
      ? computeLivePeerRow(state.data, latestContexts, now) : null;
    scheduleLiveChartRender();
  }
  window.addEventListener("markets:quote", e => { latestQuote = e.detail; applyQuote(); });
  window.addEventListener("markets:contexts", e => { latestContexts = e.detail; applyContexts(); });

  // Without JavaScript the whole archive remains accessible.
  function wireEarnings() {
    const button = $("earnings-more");
    if (!button) return;
    const older = Array.from($("earnings-rows").rows).slice(8);
    const label = button.textContent;
    function expand(open) {
      older.forEach(row => { row.hidden = !open; });
      button.setAttribute("aria-expanded", String(open));
      button.textContent = open ? "Show fewer" : label;
    }
    expand(false);
    button.hidden = false;
    button.addEventListener("click", () => expand(button.getAttribute("aria-expanded") !== "true"));
  }

  async function initialize() {
    if (!slug) return;
    wireEarnings();
    wireRanges();
    wireDistributionCenter();
    try {
      const version = page.dataset.historyVersion;
      const data = await json(`/markets/data/${slug}.json?v=${encodeURIComponent(version)}`);
      if (data.rawSymbol !== page.dataset.coin) throw new Error("Instrument mismatch");
      if (data.generatedAt !== version || !canExtendHistory(data, marketDate.format(new Date()))) {
        text("chart-disclosure", `Spot through ${dateLabel(data.spot.at(-1).d, true)}. Perpetual through ${dateLabel(data.perp.at(-1).d, true)}. History update pending. Live quotes appear separately.`);
      }
      state.data = data;
      updateCopy(data);
      applyContexts();
      applyQuote();
      renderAllCharts();
    } catch (error) {
      const stage = $("market-chart-stage");
      if (stage) stage.innerHTML = `<div class="chart-error">Market history unavailable.<br>${escapeHtml(error.message || error)}</div>`;
      const ratioStage = $("ratio-chart-stage");
      if (ratioStage) ratioStage.innerHTML = '<div class="chart-error">Return ratio unavailable.</div>';
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize);
  else initialize();
})();
