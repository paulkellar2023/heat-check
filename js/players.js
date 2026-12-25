// Players screen: one player as a trading card that flips, his seasons as a film, his twins, and his profile in words.
import { esc } from "./app.js?v=1225-1619";
import { mix, fold, span, signed, ZONE_NAME, past, loadPast, offense, defense, change, unpack, courtSvg, effHtml, COURT_NOTE, courtHover, axesSvg, middle, styleHtml, chips, createdHtml, short } from "./shared.js?v=1225-1619";

let kind = "dna", among = "now", flipped = false, timer = null, zoom = true;
const W = 800, H = 480, PAD = 30;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const median = (v) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : null);
const shade = (t) => "rgb(" + [243, 233, 210].map((c, i) => Math.round(c + ([27, 31, 59][i] - c) * t)).join(",") + ")";     // old = light, new = dark

export async function renderPlayers(root, { players, meta, byId }, params) {
  clearInterval(timer);
  const xs = players.map((p) => p.x), x0 = Math.min(...xs), x1 = Math.max(...xs);
  const ys = players.map((p) => p.y), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const unit = Math.min((W - 2 * PAD) / (x1 - x0), (H - 2 * PAD) / (y1 - y0));          // one scale for both axes, so the length of a step on screen is true
  const px = (q) => W / 2 + (q.x - (x0 + x1) / 2) * unit, py = (q) => H / 2 - (q.y - (y0 + y1) / 2) * unit;
  // length of every step between two seasons in a row, for a scale. A step into this season is compared with cards of the same kind only.
  const steps = players.flatMap((q) => q.career.slice(1).map((c, i) => ({ card: q.card, now: c.season === meta.season, gap: c.season - q.career[i].season, d: dist(c, q.career[i]) }))).filter((s) => s.gap === 1);
  const ref = (now, kindOf) => median(steps.filter((s) => s.now === now && (!now || s.card === kindOf)).map((s) => s.d));
  const tone = (p) => mix(Math.max(0, Math.min(1, 1 - (p.x - x0) / (x1 - x0))));
  const rank = (v) => Math.round(100 * xs.filter((u) => u <= v).length / xs.length);
  const last = span(meta.season - 1);
  const top = players.reduce((a, b) => (b.fga > a.fga ? b : a));
  let id = Number(params.get("p")) || top.id, season = Number(params.get("s")) || meta.season;
  if (season !== meta.season || !byId.has(id)) {
    try { await loadPast(); } catch (e) { season = meta.season; id = byId.has(id) ? id : top.id; }
  }
  const card = (y) => y === meta.season ? byId.get(id) : past && past.byKey.get(`${id}-${y}`);
  if (!card(season)) { id = top.id; season = meta.season; }
  const league = (p) => p.season !== undefined ? past.seasons[p.season] : meta;
  const seasons = () => [...new Set([...(past ? past.players.filter((q) => q.id === id).map((q) => q.season) : (byId.get(id) || { career: [] }).career.map((c) => c.season)),
    ...(byId.has(id) ? [meta.season] : [])])].sort();

  root.innerHTML = `
  <section class="players">
    <div class="find"><input id="pfind" type="search" list="pnames" placeholder="Find a player" aria-label="Find a player" autocomplete="off">
      <datalist id="pnames">${players.map((p) => `<option value="${esc(p.name)}">`).join("")}</datalist></div>
    <div class="deck">
      <div class="card-col">
        <div class="tcard" id="tcard"></div>
        <button class="pill" id="flip">Flip the card</button>
      </div>
      <div class="side">
        <div id="film"></div>
        <div id="ppath"></div>
        <div id="ptwins"></div>
      </div>
    </div>
    <div class="profile" id="pprofile"></div>
  </section>`;

  // one line of numbers per game, for example "26.5 PTS, 3.0 REB". The last number of a line is FG%.
  const stats = (v) => v.map((x, i) => (x === null ? "" : i === v.length - 1 ? `${x.toFixed(1)} FG%` : `${x.toFixed(1)} ${meta.stat_names[i]}`)).filter(Boolean).join(", ");

  function twins(p) {
    const raw = p.season !== undefined ? p[`${among}_${kind}`] : among === "now" ? p[`${kind}_twins`] : p[`past_${kind}_twins`];
    return (raw || []).slice(0, 5).map((t) => ({ ...t, name: t.name || (byId.get(t.id) || {}).name })).filter((t) => t.name);
  }

  // His point on the atlas in each season, joined in order. The bold arrow is the step into the season on the card.
  function pathHtml(p) {
    const t = byId.has(id) ? byId.get(id).career : past.players.filter((q) => q.id === id).sort((a, b) => a.season - b.season);
    const head = `<div class="label" style="margin:18px 0 8px">Fig. 2 / His path on the map</div>`;
    if (t.length < 2) return `${head}<p class="small">He has one season with a card, so there is no path yet.</p>`;
    const k = t.findIndex((c) => c.season === season), pts = t.map((c) => [px(c), py(c)]);
    let v = [0, 0, W, H];
    if (zoom) {
      const xa = pts.map((q) => q[0]), ya = pts.map((q) => q[1]), w = Math.max(W * .15, (Math.max(...xa) - Math.min(...xa)) * 1.6, (Math.max(...ya) - Math.min(...ya)) * 1.6 * W / H);
      v = [(Math.min(...xa) + Math.max(...xa) - w) / 2, (Math.min(...ya) + Math.max(...ya) - w * H / W) / 2, w, w * H / W];
    }
    const narrow = Math.min(2, Math.max(1, 640 / (root.querySelector("#ppath").clientWidth || 640))), u = v[2] / W * narrow, mx = pts.reduce((a, q) => a + q[0], 0) / pts.length, my = pts.reduce((a, q) => a + q[1], 0) / pts.length;
    const seg = pts.slice(1).map(([bx, by], i) => {
      const [ax, ay] = pts[i], len = Math.hypot(bx - ax, by - ay), cut = len > 20 * u ? 9 * u / len : 0, hot = i + 1 === k;
      return `<line class="seg${hot ? " hot" : ""}${t[i + 1].season - t[i].season > 1 ? " gap" : ""}" x1="${ax.toFixed(1)}" y1="${ay.toFixed(1)}" x2="${(bx - (bx - ax) * cut).toFixed(1)}" y2="${(by - (by - ay) * cut).toFixed(1)}" stroke-width="${((hot ? 4.5 : 2.5) * u).toFixed(2)}"${t[i + 1].season - t[i].season > 1 ? ` stroke-dasharray="${(7 * u).toFixed(1)} ${(5 * u).toFixed(1)}"` : ""}${cut ? ` marker-end="url(#${hot ? "arr-hot" : "arr"})"` : ""}/>`;
    }).join("");
    // season labels: the season on the card first, then the newest and the oldest. Each takes the first place that is clear of points and labels.
    const spots = [[0, -18], [0, 20], [32, 1], [-32, 1], [26, -15], [-26, -15], [26, 17], [-26, 17], [0, -34], [0, 36], [58, 1], [-58, 1]], taken = [], label = {};
    [k, t.length - 1, 0, ...t.keys()].filter((i, n, a) => i >= 0 && a.indexOf(i) === n && (zoom || n < 3)).forEach((i) => {
      const far = Math.hypot(pts[i][0] - mx, pts[i][1] - my) || 1, out = [(pts[i][0] - mx) / far * 30, (pts[i][1] - my) / far * 19];
      const at = [out, ...spots].map(([a, b]) => [pts[i][0] + a * u, pts[i][1] + b * u]);
      const clear = ([x, y]) => taken.every(([a, b]) => Math.abs(a - x) > 44 * u || Math.abs(b - y) > 16 * u) && pts.every(([a, b]) => Math.abs(a - x) > 28 * u || Math.abs(b - y) > 14 * u);
      label[i] = at.find(clear) || at[0];
      taken.push(label[i]);
    });
    const marks = t.map((c, i) => {
      const [x, y] = pts[i], on = i === k;
      const text = label[i] ? `<text class="pt-text" x="${label[i][0].toFixed(1)}" y="${(label[i][1] + 5 * u).toFixed(1)}" text-anchor="middle" font-size="${(15 * u).toFixed(1)}" stroke-width="${(4 * u).toFixed(1)}">${span(c.season).slice(2)}</text>` : "";
      return `<circle class="pt" data-season="${c.season}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${((on ? 8.5 : 6.5) * u).toFixed(1)}" fill="${on ? "var(--tomato)" : shade(.15 + .85 * i / (t.length - 1))}" stroke-width="${(2 * u).toFixed(1)}"><title>${span(c.season)}</title></circle>${text}`;
    }).join("");
    let words = `${span(season)} is the first season on his path.`;
    if (k > 0) {
      const a = t[k - 1], b = t[k], now = b.season === meta.season, r = b.season - a.season === 1 ? ref(now, p.card) : null, dx = b.x - a.x, dy = b.y - a.y;
      const way = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "toward the rim" : "toward jump shots") : (dy > 0 ? "toward rim and corners" : "toward the in-between game");
      words = `The bold arrow is his step from ${span(a.season)} to ${span(b.season)}: he moved ${way}.`
        + (r ? ` That is ${(dist(a, b) / r).toFixed(1)} times a typical season-to-season move${now && p.card === "own" ? " for players with few shots so far" : ""}.` : "")
        + (now && p.card === "own" ? ` With under ${meta.min_attempts} shots, his ${span(b.season)} point still leans on ${span(a.season)}, so the true move is probably bigger.` : "");
    }
    return `${head}
      <div class="switch"><button data-zoom="1" aria-pressed="${zoom}">Close-up</button><button data-zoom="0" aria-pressed="${!zoom}">Whole map</button></div>
      <div class="plot" style="margin-top:8px"><svg viewBox="${v.map((n) => n.toFixed(1)).join(" ")}" role="img" aria-label="Path of ${esc(p.name)} on the player map, ${span(t[0].season)} to ${span(t[t.length - 1].season)}">
        <defs>${[["arr", "#1B1F3B"], ["arr-hot", "#E4572E"]].map(([n, c]) => `<marker id="${n}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0,0L10,5L0,10z" fill="${c}"/></marker>`).join("")}</defs>
        ${axesSvg(v, v[2] / W * Math.min(narrow, 1.5), [px({ x: middle(xs) }), py({ y: middle(ys) })], narrow > 1.2)}
        ${players.filter((q) => q.id !== id).map((q) => `<circle class="bg" cx="${px(q).toFixed(1)}" cy="${py(q).toFixed(1)}" r="${(3.5 * u).toFixed(1)}"/>`).join("")}
        ${seg}${marks}</svg></div>
      <p class="small" style="margin-top:8px">${words}</p>
      <p class="small">Grey dots: the current players. Dashed lines: the middle player in each direction. Left: jump shooters, right: rim finishers. Up: rim and corners only, down: the in-between game. Light to dark: old to new. A dashed line skips a season with no card. Click a season to put it on the card.</p>`;
  }

  function draw() {
    const p = unpack(card(season)), lg = league(p), when = span(season), names = [...(p.three_and_d ? ["3 and D"] : []), ...p.tags];
    const z = p.zones, list = p.card === "position" ? [] : twins(p), all = seasons(), e = p.eff && p.eff.efg !== null ? p.eff : null;
    root.querySelector("#tcard").className = `tcard${flipped ? " flipped" : ""}${p.role ? " two" : ""}`;
    root.querySelector("#tcard").innerHTML = `
      <div class="face front" style="--tone:${tone(p)}">
        <div class="band"><span>Heat Check</span><span>${when}</span></div>
        <div class="art">${courtSvg(p, lg, meta, p.name)}</div>
        <div class="ribbons"><div class="ribbon">${esc(names[0])}</div>${p.role ? `<div class="ribbon role">${esc(p.role)}</div>` : ""}</div>
        <div class="strip"><div><b>${p.fga}</b>shots</div>${e ? `<div><b>${e.efg.toFixed(1)}</b>eFG%</div><div><b>${signed(e.efg - e.xefg)}</b>vs. an average shooter</div>` : ""}</div>
        <div class="plate"><div class="pname">${esc(p.name)}</div><div class="pteam">${esc(p.team || "")}</div></div>
      </div>
      <div class="face back">
        <div class="band"><span>${esc(p.name)}</span><span>${when}</span></div>
        <div class="label">Shot zones</div>
        ${meta.zones.map((zn, k) => `<div class="zrow"><span>${ZONE_NAME[zn]}</span><div class="track"><b style="left:${Math.min(z.pct[k], 99)}%"></b></div><em>${z.share[k]}%</em></div>`).join("")}
        <div class="small">Number: share of his shots. Dot: his place among all players, low to high.</div>
        ${p.uniqueness !== undefined && p.uniqueness !== null ? `<div class="label" style="margin-top:8px">Scores, 0 to 100</div>
          <div class="scores"><div><b>${p.uniqueness}</b>Uniqueness<small>few players shoot like him</small></div><div><b>${p.focus}</b>Focus<small>his games look alike</small></div></div>` : ""}
        ${e ? effHtml(p, lg, meta) : ""}
        ${p.card === "own" ? `<div class="small">Few shots so far: blended with his ${last} season.</div>` : p.card === "position" ? `<div class="small">Early card: few shots so far.</div>` : ""}
      </div>`;
    root.querySelector("#film").innerHTML = `
      <div class="label" style="margin-bottom:8px">Fig. 1 / His seasons</div>
      <div class="switch">${all.map((y) => `<button data-season="${y}" aria-pressed="${y === season}">${span(y)}</button>`).join("")}
        ${all.length > 1 ? `<button id="play" aria-pressed="${timer !== null}">${timer !== null ? "Stop" : "Play the film"}</button>` : ""}</div>
      <p class="small" style="margin-top:8px">${all.length > 1 ? "Pick a season to put it on the card. A season needs " + meta.min_attempts + " shots." : "This is his only season with a card."}</p>`;
    root.querySelector("#ppath").innerHTML = pathHtml(p);
    root.querySelector("#ptwins").innerHTML = p.card === "position" ? `<div class="note">Twins start at ${meta.min_attempts} shots.</div>` : `
      <div class="label" style="margin:18px 0 8px">Fig. 3 / Five nearest twins${p.season !== undefined ? " of this season" : ""}</div>
      <div class="switch"><button data-kind="dna" aria-pressed="${kind === "dna"}">Shot DNA</button><button data-kind="spot" aria-pressed="${kind === "spot"}">Same spots</button>${meta.stat_names ? `<button data-kind="stat" aria-pressed="${kind === "stat"}">Same stats</button>` : ""}</div>
      <div class="switch" style="margin-top:6px"><button data-among="now" aria-pressed="${among === "now"}">Among current players</button><button data-among="past" aria-pressed="${among === "past"}">Among past seasons</button></div>
      ${kind === "stat" && p.stats ? `<p class="statline" style="margin-top:8px"><b>${esc(short(p.name))}:</b> ${stats(p.stats)}</p>` : ""}
      <ol class="twins">${list.map((t) => `<li><a href="#/players?p=${t.id}${t.season === undefined ? "" : `&s=${t.season}`}">${esc(t.name)}${t.season === undefined ? "" : `, ${span(t.season)}`}</a><div class="meter"><i style="width:${Math.round(Math.max(0, t.sim) * 100)}%"></i></div><span>${kind === "stat" ? `${Math.round(t.sim * 100)}%` : t.sim.toFixed(2)}</span>${kind === "stat" ? `<em>${stats(t.line)}</em>` : ""}</li>`).join("")}</ol>
      ${kind === "stat" ? `<p class="small" style="margin-top:8px">${!list.length ? (p.season !== undefined ? "The stats list is for this season's cards only. " : `He needs ${meta.stat_gate[0]} games and ${meta.stat_gate[1]} minutes a game for this list. `) : ""}Same stats: the players whose numbers per game are most alike in points, rebounds, assists, threes made and free throws made. This list uses no shot map and no model. FG% is shown but not used: it was not steady enough between odd and even games. 100% = identical, 0% = as far apart as the two most different players this season.</p>` : `
      <p class="small" style="margin-top:8px">${kind === "dna" ? "Shot DNA: the players the model finds most alike. It looks at where he shoots, what he makes, and how many of his shots come on the move." : "Same spots: the players who shoot from the same places."} 1.00 = identical.</p>`}`;
    root.querySelector("#pprofile").innerHTML = `
      <div class="label">Profile / ${esc(p.name)}, ${when}</div>
      <h3>${esc(names[0])}</h3>
      ${chips(p, names.slice(1), meta)}
      <h4 class="off">Offense, ${when}</h4><p>${esc(offense(p, meta.zones, rank(p.x)))}</p>
      ${p.season === undefined && styleHtml(p, meta) ? `<h4 class="how">How he plays, ${when}</h4>${styleHtml(p, meta)}` : ""}
      ${p.season === undefined && p.created ? `<h4 class="how">The shots he set up, ${span(p.created.season)}</h4>${createdHtml(p, players)}` : ""}
      ${p.defense ? `<h4 class="def">Defense, ${last}</h4>${defense(p)}` : ""}
      ${p.zone_change ? `<h4 class="chg">Change in his offense from ${last}</h4>${change(p, meta.zones)}` : ""}
      ${COURT_NOTE}`;
    history.replaceState(null, "", `#/players?p=${id}${season === meta.season ? "" : `&s=${season}`}`);
  }

  async function go(y) {
    if (y !== meta.season) { try { await loadPast(); } catch (e) { return; } }
    if (card(y)) { season = y; draw(); }
  }
  courtHover(root.querySelector("#tcard"), () => { const p = card(season); return [p, league(p)]; });
  root.querySelector("#pfind").addEventListener("change", (e) => {
    const q = fold(e.target.value.trim()), hit = q && (players.find((p) => fold(p.name) === q) || players.find((p) => fold(p.name).includes(q)));
    if (hit) location.hash = `#/players?p=${hit.id}`;
  });
  root.querySelector(".players").addEventListener("click", async (e) => {
    const b = e.target.closest("button, circle[data-season]");
    if (!b) return;
    if (b.id === "flip") { flipped = !flipped; root.querySelector("#tcard").classList.toggle("flipped", flipped); }
    else if (b.id === "play") {
      if (timer !== null) { clearInterval(timer); timer = null; draw(); return; }
      try { await loadPast(); } catch (err) { return; }
      const all = seasons();
      let k = 0;
      season = all[0];
      timer = setInterval(() => { if (!root.isConnected || !root.querySelector("#tcard")) { clearInterval(timer); timer = null; return; } k = (k + 1) % all.length; season = all[k]; draw(); }, 1400);
      draw();
    } else if (b.dataset.season) { clearInterval(timer); timer = null; go(Number(b.dataset.season)); }
    else if (b.dataset.zoom) { zoom = b.dataset.zoom === "1"; draw(); }
    else if (b.dataset.kind) { kind = b.dataset.kind; draw(); }
    else if (b.dataset.among) { among = b.dataset.among; draw(); }
  });
  draw();
}
