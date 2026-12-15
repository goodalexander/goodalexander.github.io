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
    if (key === "change") cell.className = value > 0 ? "up" : value < 0 ? "down" : "";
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
  document.querySelectorAll("[data-peer-raw-symbol]").forEach(el => {
    const key = el.dataset.peerRawSymbol;
    venues.add(key.includes(":") ? key.split(":")[0] : "");
  });
  let pending = false;
  async function poll() {
    if (pending || document.hidden || !navigator.onLine) return;
    pending = true;
    const contexts = {};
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
    pending = false;
    freshness();
    window.dispatchEvent(new CustomEvent("markets:contexts", {detail: contexts}));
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
    let group = "All";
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
    document.querySelectorAll("[data-sort]").forEach(btn => btn.onclick = () => {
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

  async function intraday() {
    if (!coin || document.hidden) return;
    const endTime = Date.now(), startTime = endTime - 86400000;
    const svg = $("plot");
    const label = $("readout");
    try {
      const candles = await info({type:"candleSnapshot",req:{coin,interval:"15m",startTime,endTime}});
      const data = candles.filter(c => c.s === coin && c.t >= startTime && c.t <= endTime && +c.c > 0);
      if (data.length < 2) throw new Error("No history");
      const prices = data.map(c => Number(c.c));
      const min = Math.min(...data.map(c => +c.l || +c.c)), max = Math.max(...data.map(c => +c.h || +c.c));
      const points = data.map((c,i) => [(c.t - startTime) / 86400000 * 600, max === min ? 78 : 146 - (prices[i] - min) / (max-min) * 136]);
      const color = prices.at(-1) >= prices[0] ? "#09725c" : "#b73320";
      const path = "M" + points.map(p => p.join(",")).join(" L");
      const last = points.at(-1);
      svg.innerHTML = `<defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".18"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
        <path d="${path} L${last[0]},156 L${points[0][0]},156 Z" fill="url(#fill)"/>
        <path d="${path}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"/>
        <circle cx="${last[0]}" cy="${last[1]}" r="3.8" fill="${color}"/> `;
      const caption = "Perpetual trades · 15 min";
      label.textContent = caption;
      $("start").textContent = "Low " + usd(min);
      $("end").textContent = "High " + usd(max);
      svg.setAttribute("aria-label", caption + ", trade range from " + usd(min) + " to " + usd(max));
      svg.onpointermove = event => {
        const rect = svg.getBoundingClientRect();
        const x = (event.clientX-rect.left) / rect.width * 600;
        const i = points.reduce((best,p,j) => Math.abs(p[0]-x) < Math.abs(points[best][0]-x) ? j : best, 0);
        label.textContent = clock(data[i].t).slice(0,5) + " UTC · " + usd(prices[i]);
        svg.querySelector("circle").setAttribute("cx", points[i][0]);
        svg.querySelector("circle").setAttribute("cy", points[i][1]);
      };
      svg.onpointerleave = () => {
        label.textContent = caption;
        svg.querySelector("circle").setAttribute("cx", last[0]);
        svg.querySelector("circle").setAttribute("cy", last[1]);
      };
    } catch {
      label.textContent = "Intraday prices unavailable";
      svg.replaceChildren();
      $("start").textContent = $("end").textContent = "";
    }
  }

  function suspend() {
    clearTimeout(retryTimer);
    const old = stream;
    stream = null;
    old?.close();
  }
  function resume() { poll(); connect(); intraday(); }
  if (!coin) directory();
  resume();
  setInterval(poll, 20000);
  setInterval(intraday, 60000);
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
