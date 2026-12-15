// Live venue data is deliberately independent of the dated research files.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const coin = document.body.dataset.coin;
  const rows = coin ? [document.querySelector(".profile")] : Array.from(document.querySelectorAll("tr[data-symbol]"));
  const assets = new Map(rows.map(row => [coin || row.dataset.symbol, row]));
  const latest = new Map();
  const clock = ms => new Date(ms).toISOString().slice(11, 19) + " UTC";
  const usd = n => n > 0 && Number.isFinite(n) ? "$" + n.toLocaleString("en-US", {
    maximumFractionDigits: n < 1 ? 7 : n < 100 ? 5 : 3, minimumFractionDigits: 2
  }) : "—";
  const compact = n => Number.isFinite(n) && n >= 0 ? "$" + n.toLocaleString("en-US", {
    notation: "compact", maximumFractionDigits: 2
  }) : "—";
  const percentage = (n, digits) => Number.isFinite(n) ? (n > 0 ? "+" : "") + n.toFixed(digits) + "%" : "—";
  function show(row, key, value, formatted) {
    const cell = row.querySelector("[data-" + key + "]");
    if (!cell) return;
    cell.textContent = formatted;
    row.dataset["value" + key] = String(value);
    if (["change","midchange","gap","week","gapweek","apr"].includes(key)) cell.className = value > 0 ? "up" : value < 0 ? "down" : "";
  }
  function record(symbol, ctx, source, sent) {
    const row = assets.get(symbol);
    const price = Number(ctx?.markPx);
    if (!row || !Number.isFinite(price) || price <= 0 || latest.get(symbol)?.at > sent) return;
    const change = +ctx.prevDayPx > 0 ? (price / Number(ctx.prevDayPx) - 1) * 100 : NaN;
    const volume = parseFloat(ctx.dayNtlVlm);
    const interest = parseFloat(ctx.openInterest) * price;
    const funding = parseFloat(ctx.funding) * 100;
    show(row, "price", price, usd(price));
    show(row, "change", change, percentage(change, 2));
    show(row, "volume", volume, compact(volume));
    show(row, "interest", interest, compact(interest));
    show(row, "oracle", +ctx.oraclePx, usd(+ctx.oraclePx));
    show(row, "funding", funding, percentage(funding, 5));
    if (coin) {
      const mid = +ctx.midPx > 0 ? +ctx.midPx : price;
      const move = +ctx.prevDayPx > 0 ? (mid / ctx.prevDayPx - 1) * 100 : NaN;
      $("mid-source").textContent = +ctx.midPx > 0 ? "Perpetual mid" : "Perpetual mark";
      show(row, "mid", mid, usd(mid));
      show(row, "midchange", move, percentage(move, 2));
      window.dispatchEvent(new CustomEvent("markets:quote", {detail:ctx}));
    }
    latest.set(symbol, {at: Date.now(), source});
  }

  function freshness() {
    let fresh = 0, newest = 0;
    const now = Date.now();
    for (const [symbol, row] of assets) {
      const quote = latest.get(symbol);
      if (!quote) continue;
      newest = Math.max(newest, quote.at);
      const stale = !navigator.onLine || now - quote.at > (quote.source === "stream" ? 15000 : 45000);
      row.classList.toggle("stale", stale);
      if (!stale) fresh++;
    }
    const state = $("status");
    state.classList.toggle("ok", fresh === assets.size);
    state.textContent = fresh ? coin ? latest.get(coin).source === "stream" ? "Live" : "Latest snapshot" :
      fresh + " / " + assets.size + " current" : newest ? "Stale · last received" : "Prices unavailable";
    if (coin) $("mid-status").textContent = state.textContent + (newest ? " · " + clock(newest) : "");
    if (newest) {
      $("received").dateTime = new Date(newest).toISOString();
      $("received").textContent = (fresh ? "" : new Date(newest).toISOString().slice(0,10) + " ") + clock(newest);
    }
  }

  async function info(body) {
    const res = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body),
      cache: "no-store", signal: AbortSignal.timeout(9500)
    });
    if (!res.ok) throw new Error("Venue unavailable");
    return res.json();
  }
  const venues = new Set(Array.from(assets.keys(), x => x.includes(":") ? x.split(":")[0] : ""));
  for (const peer of document.querySelectorAll("[data-peer-raw-symbol]")) {
    const symbol = peer.dataset.peerRawSymbol;
    venues.add(symbol.includes(":") ? symbol.split(":")[0] : "");
  }
  const baskets = new Map(coin ? [] : rows.map(row => [row, JSON.parse(row.dataset.peers)]));
  function rankGaps() {
    const magnitude = row => Math.abs(+row.dataset.valuegap) || 0;
    rows.sort((a,b) => magnitude(b) - magnitude(a));
    document.querySelector("tbody").append(...rows);
  }
  function compare(contexts) {
    const change = symbol => {
      const ctx = contexts[symbol];
      return +ctx?.prevDayPx > 0 && +ctx.markPx > 0 ? (ctx.markPx / ctx.prevDayPx - 1) * 100 : NaN;
    };
    for (const [row, peers] of baskets) {
      let sum = 0, weight = 0;
      for (const peer of peers) {
        const move = change(peer.rawSymbol);
        if (!Number.isFinite(move) || !(peer.weight > 0)) continue;
        sum += move * peer.weight;
        weight += peer.weight;
      }
      const gap = change(row.dataset.symbol) - sum / weight;
      show(row, "gap", gap, percentage(gap,2));
    }
  }
  let pending = false;
  async function poll() {
    if (pending || document.hidden || !navigator.onLine) return;
    pending = true;
    const contexts = Object.create(null);

    await Promise.allSettled(Array.from(venues, async dex => {
      const sent = Date.now();
      const [meta, ctxs] = await info({type: "metaAndAssetCtxs", ...(dex ? {dex} : {})});
      if (meta.universe.length !== ctxs.length || Date.now() - sent > 12000) return;
      meta.universe.forEach((asset, i) => {
        if (asset.isDelisted || !ctxs[i]) return;

        contexts[asset.name] = ctxs[i];
        record(asset.name, ctxs[i], "snapshot", sent);
      });
    }));
    if (coin) window.dispatchEvent(new CustomEvent("markets:contexts", {detail:contexts}));
    else {
      compare(contexts);
      if ($("largest-gap").getAttribute("aria-pressed") === "true") rankGaps();
    }
    pending = false;
    freshness();

  }

  let stream, retry = 1000, retryTimer, lastMessage = 0;
  function connect() {
    if (!coin || stream || !navigator.onLine || document.hidden || !window.WebSocket) return;
    const ws = new WebSocket("wss://api.hyperliquid.xyz/ws");
    stream = ws;
    lastMessage = Date.now();
    ws.onopen = () => ws.send(JSON.stringify({method:"subscribe",subscription:{type:"activeAssetCtx",coin}}));
    ws.onmessage = event => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (ws !== stream || msg.channel !== "activeAssetCtx" || msg.data?.coin !== coin) return;
      retry = 1000;
      lastMessage = Date.now();
      record(coin, msg.data.ctx, "stream", lastMessage);
      freshness();
    };
    ws.onclose = () => {
      if (stream !== ws) return;
      stream = null;
      retryTimer = setTimeout(connect, retry);
      retry = Math.min(60000, retry * 2);
    };
  }

  function directory() {
    const body = document.querySelector("tbody");
    const search = $("find");
    for (const row of rows) {
      for (const key of ["week","gapweek","apr"]) {
        const value = parseFloat(row.querySelector("[data-" + key + "]").dataset[key]);
        show(row,key,value,percentage(value,2));
      }
    }
    let group = "All";
    document.addEventListener("keydown", event => {
      if (event.key === "/" && !event.metaKey && !event.ctrlKey && event.target !== search) {
        event.preventDefault();
        search.focus();
      }
    });
    search.onkeydown = event => {
      if (event.key === "Enter") body.querySelector("tr:not([hidden]) a")?.click();
    };
    function filter() {
      const q = search.value.toLowerCase().trim();
      rows.forEach(row => {
        row.hidden = (group !== "All" && row.dataset.group !== group) || !row.dataset.name.toLowerCase().includes(q);
      });
      $("empty").hidden = rows.some(row => !row.hidden);
    }
    search.oninput = filter;
    const buttons = document.querySelectorAll("button[data-group]");
    buttons.forEach(btn => btn.onclick = () => {
      group = btn.dataset.group;
      buttons.forEach(b => b.setAttribute("aria-pressed", String(b === btn)));
      filter();
    });
    $("largest-gap").onclick = () => {
      document.querySelectorAll("[aria-sort]").forEach(el => el.removeAttribute("aria-sort"));
      $("largest-gap").setAttribute("aria-pressed", "true");
      rankGaps();
    };
    document.querySelectorAll("[data-sort]").forEach(btn => btn.onclick = () => {
      $("largest-gap").setAttribute("aria-pressed", "false");
      const key = btn.dataset.sort;
      const asc = btn.parentNode.getAttribute("aria-sort") === "descending";
      document.querySelectorAll("[aria-sort]").forEach(el => el.removeAttribute("aria-sort"));
      btn.parentNode.setAttribute("aria-sort", asc ? "ascending" : "descending");
      rows.sort((a,b) => {
        const field = key === "name" ? key : "value" + key;
        const x = a.dataset[field], y = b.dataset[field];
        if (key === "name") return x.localeCompare(y) * (asc ? 1 : -1);
        if (!Number.isFinite(+x) || !Number.isFinite(+y)) return Number.isFinite(+y) - Number.isFinite(+x);
        return (x - y) * (asc ? 1 : -1);
      });
      body.append(...rows);
    });
    for (const row of rows) row.onclick = e => {
      if (!e.target.closest("a") && !window.getSelection().toString()) row.querySelector("a").click();
    };
    filter();
  }

  function suspend() {
    clearTimeout(retryTimer);
    const old = stream;
    stream = null;
    old?.close();
  }
  function resume() { poll(); connect(); }
  if (!coin) directory();
  else {
    const picker = $("instrument-select");
    picker.onchange = () => { window.location.assign(picker.value); };
    window.addEventListener("pageshow", () => { picker.value = window.location.pathname; });
  }
  resume();
  setInterval(poll, 20000);

  setInterval(() => {
    if (!pending || latest.size) freshness();
    if (stream && Date.now() - lastMessage > 18000) stream.close();
  }, 2000);
  window.addEventListener("pagehide", suspend);
  window.addEventListener("pageshow", e => { if (e.persisted) resume(); });
  window.addEventListener("offline", () => {suspend(); freshness();});
  window.addEventListener("online", resume);
  document.addEventListener("visibilitychange", () => document.hidden ? suspend() : resume());
})();
