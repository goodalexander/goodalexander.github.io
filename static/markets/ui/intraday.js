// Five-minute trades are kept separate from the daily, funding-adjusted return series.
(() => {
  "use strict";
  const coin = document.body.dataset.coin;
  const panel = document.getElementById("intraday");
  const stage = document.getElementById("intraday-stage");
  const readout = document.getElementById("intraday-readout");
  const status = document.getElementById("intraday-status");
  const timeZone = "America/New_York";
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone });
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const step = 300000;
  const money = value => "$" + value.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: value >= 100 ? 2 : value >= 1 ? 4 : 7});
  let busy = false, bars = [], selected = null, day = "", lastFetch = 0;

  function startOfDay(day) {
    // Midnight in New York is 04:00 or 05:00 UTC, even on the clock-change dates.
    const early = Date.parse(day + "T04:00:00Z");
    return date.format(early) === day ? early : early + 3600000;
  }

  function draw() {
    if (panel.hidden || !bars.length) return;
    const viewport = stage.parentElement;
    const latest = bars.at(-1);
    const follow = !stage.firstElementChild || viewport.scrollWidth - viewport.clientWidth - viewport.scrollLeft < 12;
    const start = startOfDay(day);
    const slots = 1 + Math.round((latest.t - start) / step);
    const width = Math.max(viewport.clientWidth, 560, slots * 5 + 120);
    const height = Math.min(480, Math.max(310, viewport.clientWidth * .42));
    const left = 16, right = width - 107, top = 24, bottom = height - 39;
    const advance = (right - left) / slots;
    const x = t => left + ((t - start) / step + .5) * advance;
    const high = Math.max(...bars.map(b => b.h)), low = Math.min(...bars.map(b => b.l));
    const pad = Math.max((high - low) * .07, high * .0001);
    const y = v => top + (high + pad - v) * (bottom - top) / (high - low + 2 * pad);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("aria-hidden", "true");
    function add(name, props, label) {
      const el = document.createElementNS(svg.namespaceURI, name);
      for (const [key,value] of Object.entries(props)) el.setAttribute(key, value);
      if (label) el.textContent = label;
      svg.appendChild(el);
      return el;
    }
    for (let i=0; i<6; i++) {
      const value = high - (high - low) * i / 5;
      if (i && high === low) break;
      add("line", {x1:left, x2:right, y1:y(value), y2:y(value), class:"market-grid"});
      if (Math.abs(y(value) - y(latest.c)) > 21) add("text", {x:right+9,y:y(value)+4,class:"market-axis"},money(value));
    }
    const stride = [1,2,3,6,12,24,36,48].find(n => n * advance >= 77) || 48;
    for (let i=0; i<slots; i+=stride) {
      const t = start+i*step;
      add("text", {x:Math.max(25,x(t)), y:height-10, "text-anchor":"middle", class:"market-axis"}, time.format(t));
    }
    const body = Math.min(22, advance * .69);
    for (const bar of bars) {
      const cx = x(bar.t);
      const color = bar.c >= bar.o ? "var(--green)" : "var(--red)";
      add("line", {x1:cx, x2:cx, y1:y(bar.h), y2:y(bar.l), stroke:color, "stroke-width":1.2});
      add("rect", {x:cx-body/2, width:body, y:y(Math.max(bar.o,bar.c)), height:Math.max(1.4,Math.abs(y(bar.o)-y(bar.c))), fill:color, "data-bar":bar.t});
    }
    const lastY = y(latest.c);
    add("line", {x1:left, x2:right, y1:lastY, y2:lastY, stroke:"var(--ink-2)", "stroke-dasharray":"3 5"});
    add("rect",{x:right+2, y:lastY-12, width:104, height:24, fill:"var(--ink)"});
    add("text",{x:right+54, y:lastY+5, "text-anchor":"middle",fill:"var(--paper)"}, money(latest.c));
    const cross = add("line",{y1:top, y2:bottom, class:"market-crosshair"});
    stage.style.width = width + "px";
    stage.replaceChildren(svg);
    if (follow) viewport.scrollLeft = width;
    let index;
    function inspect(i, keyboard=false) {
      index = Math.max(0, Math.min(i,bars.length-1));
      const bar = bars[index], cx = x(bar.t);
      selected = index === bars.length-1 ? null : bar.t;
      cross.setAttribute("x1",cx);
      cross.setAttribute("x2",cx);
      readout.replaceChildren();
      for (const label of [time.format(bar.t)+" ET", "O "+money(bar.o), "H "+money(bar.h), "L "+money(bar.l), "C "+money(bar.c)]) {
        const field = document.createElement("span");
        field.textContent = label;
        readout.appendChild(field);
      }
      if (keyboard && (cx < viewport.scrollLeft || cx > viewport.scrollLeft+viewport.clientWidth)) viewport.scrollLeft = cx - viewport.clientWidth/2;
    }
    inspect(selected === null ? bars.length-1 : bars.findIndex(b => b.t === selected));
    svg.onpointermove = event => {
      const px = event.clientX-svg.getBoundingClientRect().left;
      inspect(bars.reduce((best,b,i) => Math.abs(x(b.t)-px) < Math.abs(x(bars[best].t)-px) ? i : best,0));
    };
    svg.onpointerleave = () => inspect(bars.length-1);
    stage.onkeydown = event => {
      const targets = {Home:0, End:bars.length-1, ArrowLeft:index-1, ArrowRight:index+1};
      if (!Object.hasOwn(targets,event.key)) return;
      event.preventDefault();
      inspect(targets[event.key],true);
    };
  }

  async function refresh() {
    if (busy || panel.hidden || document.hidden) return;
    const now = Date.now(), today = date.format(now);
    if (today !== day) {
      bars = []; day = today; selected = null; lastFetch = 0;
      stage.replaceChildren(); readout.replaceChildren();
    }
    if (!bars.length) status.textContent = "Loading five-minute candles…";
    busy = true;
    try {
      const req = {coin, interval:"5m", startTime:startOfDay(day), endTime:now};
      const res = await fetch("https://api.hyperliquid.xyz/info", {method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({type:"candleSnapshot",req}), signal:AbortSignal.timeout(9500), cache:"no-store"});
      if (!res.ok) throw new Error();
      const rows = await res.json();
      const unique = new Map();
      for (const r of rows) {
        const t=+r.t, o=+r.o, h=+r.h, l=+r.l, c=+r.c;
        if (r.s !== coin || r.i !== "5m" || !(t>=req.startTime && t<=now) || t%step ||
            !(l>0 && h>=Math.max(o,c) && l<=Math.min(o,c) && Number.isFinite(h))) continue;
        unique.set(t,{t,o,h,l,c});
      }
      if (!unique.size) throw new Error();
      bars = [...unique.values()].sort((a,b) => a.t-b.t);
      lastFetch = Date.now();
      draw();
      const last = bars.at(-1).t;
      status.textContent = `${day} · Five-minute trades since midnight New York time · Latest bar ${time.format(last)} ET${last+step > now ? " (forming)" : ""} · Updated ${time.format(lastFetch)} ET`;
    } catch {
      status.textContent = lastFetch ? `Refresh unavailable · Last update ${time.format(lastFetch)} ET` : "Today’s candles are unavailable. Retrying automatically.";
    } finally {
      busy = false;
    }
  }
  window.addEventListener("markets:intraday", refresh);
  window.addEventListener("online", refresh);
  document.addEventListener("visibilitychange", refresh);
  new ResizeObserver(draw).observe(stage.parentElement);
  setInterval(refresh, 20000);
})();
