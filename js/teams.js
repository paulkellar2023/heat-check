// Teams screen: where one team shoots, its shot choice and shot making against the league, its players on the map, and its mix of player profiles.
// With a second team picked, each figure compares the two teams. The second team can be a past NBA champion (regular-season shots).
import { esc } from "./app.js?v=1225-1634";
import { mix, fold, short, signed, span, ZONE_NAME, courtSvg, courtHover, axesSvg, middle, badge, mini, marks } from "./shared.js?v=1225-1634";

const W = 800, H = 480, PAD = 30, WORTH = [1, 1, 1, 1.5, 1.5];
const TAGS = ["Rim-first", "Short-range scorer", "Midrange scorer", "Corner spacer", "Above-the-break shooter", "Mixed diet"];
const sum = (v) => v.reduce((a, b) => a + b, 0);
const CARRY = .55;        // the part of a player's shot-making edge that stays with him on a new team (spike14: correlation 0.55 for players who changed team)
let teams = null, champs = [], view = "roster", addId = null, role = 15, needKind = "weak";

// Label places for some points of a chart: each label takes the first place that is clear of the points and of the labels before it.
function place(pts, order, u, wide) {
  const spots = [[0, -20], [0, 22], [wide, 1], [-wide, 1], [wide * .8, -16], [-wide * .8, -16], [wide * .8, 18], [-wide * .8, 18], [0, -36], [0, 38]], taken = [], out = {};
  order.forEach((i) => {
    const at = spots.map(([a, b]) => [pts[i][0] + a * u, pts[i][1] + b * u]);
    const clear = ([x, y]) => taken.every(([a, b]) => Math.abs(a - x) > wide * 1.5 * u || Math.abs(b - y) > 16 * u) && pts.every(([a, b], j) => j === i || Math.abs(a - x) > wide * .8 * u || Math.abs(b - y) > 13 * u);
    const hit = at.find(clear);
    if (hit) { out[i] = hit; taken.push(hit); }
  });
  return out;
}

export async function renderTeams(root, { players, meta, byId }, params) {
  if (!teams) {
    try { teams = await fetch("site_data/teams.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))); }
    catch (e) {
      if (root.isConnected) root.innerHTML = `<section class="later"><h2>The team file did not load</h2><p>Run the newest <code>build_now.py</code>, then copy <code>teams.json</code> to the <code>site_data</code> folder. (${esc(e.message)})</p></section>`;
      return;
    }
    champs = await fetch("site_data/champions.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : [])).catch(() => []);
  }
  if (!root.isConnected) return;                                            // the screen changed while the file loaded
  const old = (q) => q.season !== undefined, key = (q) => (old(q) ? `champ-${q.season}` : q.name), full = (q) => (old(q) ? `${span(q.season)} ${q.name}` : q.name);
  const t = teams.find((q) => q.name === params.get("t")) || teams[0], o = [...teams, ...champs].find((q) => key(q) === params.get("vs") && q !== t) || null;
  const when = span(meta.season), nick = (q) => (old(q) ? `${span(q.season).slice(2)} ` : "") + q.name.split(" ").pop(), cross = Boolean(o && old(o));
  const link = (a, b) => `#/teams?t=${encodeURIComponent(a.name)}${b ? `&vs=${encodeURIComponent(typeof b === "string" ? b : key(b))}` : ""}`;
  const lgOf = (q) => (old(q) ? q.league : meta);

  // points per 100 shots: from where a team shoots (shot choice) and from how well it shoots there (shot making)
  const lgAtt = meta.zones.map((_, k) => sum(teams.map((q) => q.eff.zone_att[k]))), lgEfg = meta.league_zone_efg, lgAll = sum(lgAtt.map((v, k) => v * lgEfg[k])) / sum(lgAtt);
  const stats = (q) => {                                                   // a champion is measured against the league of its own season
    const n = sum(q.eff.zone_att), share = q.eff.zone_att.map((v) => v / n), base = old(q) ? q.league.league_zone_efg : lgEfg, mean = old(q) ? q.league.efg : lgAll;
    const rows = meta.zones.map((z, k) => {
      const e = q.eff.zone_efg[k], p = e / 100 / WORTH[k], se = 100 * WORTH[k] * Math.sqrt(p * (1 - p) / q.eff.zone_att[k]), d = e - base[k];
      return { z, k, e, d, se, clear: Math.abs(d) >= 2 * se, pts: 2 * share[k] * d };
    });
    return { share, rows, mean, making: 2 * (q.eff.efg - q.eff.xefg), seMaking: 2 * Math.sqrt(sum(rows.map((r) => (share[r.k] * r.se) ** 2))),
      select: 2 * (q.eff.xefg - mean), seSelect: 2 * Math.sqrt(Math.max(0, sum(share.map((s, k) => s * base[k] ** 2)) - q.eff.xefg ** 2) / n) };
  };
  const A = stats(t), B = o && stats(o);
  const tone = (v, se) => (Math.abs(v) < 2 * se ? "" : v > 0 ? "up" : "down");
  const words = (q, S) => (Math.abs(S.select) < 2 * S.seSelect ? "takes shots of about average value" : S.select > 0 ? "takes better shots than the average team" : "takes worse shots than the average team") + ", and "
    + (Math.abs(S.making) >= 2 * S.seMaking ? (S.making > 0 ? "makes more of them than an average team would" : "makes fewer of them than an average team would")
      : "makes about as many of them as an average team would");
  const ladder = (q, S) => `<div class="strip">
      <div><b>${(2 * S.mean).toFixed(1)}</b>League average${old(q) ? `, ${span(q.season)}` : ""}</div>
      <div><b>${(2 * q.eff.xefg).toFixed(1)}</b>Average shooting from ${o ? `the ${esc(nick(q))}${nick(q).endsWith("s") ? "'" : "'s"}` : "this team's"} shot spots<small><span class="${tone(S.select, S.seSelect)}">${signed(S.select)}</span> shot choice</small></div>
      <div><b>${(2 * q.eff.efg).toFixed(1)}</b>What ${o ? `the ${esc(nick(q))} score` : "this team scores"}<small><span class="${tone(S.making, S.seMaking)}">${signed(S.making)}</span> shot making</small></div>
    </div>
    <p class="small" style="margin:8px 0 12px">${o ? `<b>${esc(full(q))}:</b> this team` : "This team"} ${words(q, S)}.</p>`;
  const loss = A.rows.filter((r) => r.clear && r.d < 0).sort((a, b) => a.pts - b.pts)[0], gain = A.rows.filter((r) => r.clear && r.d > 0).sort((a, b) => b.pts - a.pts)[0];
  const say = (r) => `${ZONE_NAME[r.z].toLowerCase()} (${Math.round(A.share[r.k] * 100)}% of its shots, eFG ${signed(r.d)} against the league)`;
  const table = !o
    ? `<table class="eff"><tr><th>Zone</th><th>Share</th><th>League</th><th>eFG</th><th>League</th><th>Points</th></tr>
        ${A.rows.map((r) => `<tr><td>${ZONE_NAME[r.z]}</td><td>${Math.round(A.share[r.k] * 100)}%</td><td>${Math.round(100 * lgAtt[r.k] / sum(lgAtt))}%</td><td>${r.e.toFixed(1)}%</td><td>${lgEfg[r.k].toFixed(1)}%</td><td class="${r.clear ? (r.d > 0 ? "up" : "down") : ""}">${signed(r.pts)}</td></tr>`).join("")}</table>
      ${loss || gain ? `<p class="small">${[loss && `Largest loss: ${say(loss)}.`, gain && `Largest gain: ${say(gain)}.`].filter(Boolean).join(" ")}</p>` : ""}
      <p class="small">Share = share of the team's shots. Points = the part of the shot-making number that comes from this zone.</p>`
    : `<table class="eff"><tr><th>Zone</th><th>Share, ${esc(nick(t))}</th><th>${esc(nick(o))}</th><th>${cross ? "eFG vs league" : "eFG"}, ${esc(nick(t))}</th><th>${esc(nick(o))}</th><th>Gap</th></tr>
        ${A.rows.map((r, k) => { const b = B.rows[k], d = cross ? r.d - b.d : r.e - b.e, sure = Math.abs(d) >= 2 * Math.hypot(r.se, b.se), cell = (x) => (cross ? signed(x.d) : `${x.e.toFixed(1)}%`);
          return `<tr><td>${ZONE_NAME[r.z]}</td><td>${Math.round(A.share[k] * 100)}%</td><td>${Math.round(B.share[k] * 100)}%</td><td>${cell(r)}</td><td>${cell(b)}</td><td class="${sure ? (d > 0 ? "up" : "down") : ""}">${signed(d)}</td></tr>`; }).join("")}</table>
      <p class="small">Share = share of the team's shots. ${cross ? "eFG vs league = the team's eFG minus the league's eFG in that zone, each in its own season. " : ""}Gap = the ${esc(nick(t))} minus the ${esc(nick(o))}, in points.${cross ? ` The ${esc(nick(o))} numbers are from the regular season.` : ""}</p>`;

  // the map: one scale for both axes, as on the Players screen
  const xs = players.map((p) => p.x), ys = players.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const unit = Math.min((W - 2 * PAD) / (x1 - x0), (H - 2 * PAD) / (y1 - y0));
  const px = (q) => W / 2 + (q.x - (x0 + x1) / 2) * unit, py = (q) => H / 2 - (q.y - (y0 + y1) / 2) * unit;
  const color = (p) => mix(Math.max(0, Math.min(1, 1 - (p.x - x0) / (x1 - x0))));
  const rosterOf = (q) => (old(q) ? q.roster.map((r) => ({ p: { ...r, tags: [r.tag] }, v: r.v, href: `#/players?p=${r.id}&s=${q.season}` }))
    : q.roster.map(([id, v]) => ({ p: byId.get(id), v, href: `#/players?p=${id}` })).filter((r) => r.p));
  const roster = rosterOf(t), other = o ? rosterOf(o) : [], most = (list) => Math.max(...list.map((r) => r.v));
  const text = (at, s, u) => `<text class="pt-text" x="${at[0].toFixed(1)}" y="${(at[1] + 5 * u).toFixed(1)}" text-anchor="middle" font-size="${(15 * u).toFixed(1)}" stroke-width="${(4 * u).toFixed(1)}">${esc(s)}</text>`;
  const axes = (v, narrow) => axesSvg(v, v[2] / W * Math.min(narrow, 1.5), [px({ x: middle(xs) }), py({ y: middle(ys) })], narrow > 1.2);
  const grey = (u) => players.map((q) => `<circle class="bg" cx="${px(q).toFixed(1)}" cy="${py(q).toFixed(1)}" r="${(3.5 * u).toFixed(1)}"/>`).join("");
  const square = (q, cls, half, u, href) => `${href ? `<a href="${href}">` : ""}<rect class="pt ${cls}" x="${(px(q) - half * u).toFixed(1)}" y="${(py(q) - half * u).toFixed(1)}" width="${(2 * half * u).toFixed(1)}" height="${(2 * half * u).toFixed(1)}" stroke-width="${(2 * u).toFixed(1)}"><title>${esc(full(q))}: all its shots as one point</title></rect>${href ? "</a>" : ""}`;

  function chart() {
    const narrow = Math.min(2, Math.max(1, 640 / (root.querySelector("#tmap").clientWidth || 640)));
    if (view === "roster") {
      const pts = roster.map((r) => [px(r.p), py(r.p)]), at = place(pts, [0, 1, 2, 3, 4].filter((i) => i < roster.length), narrow, 58);
      const dot = (r, mine) => `<a href="${r.href}"><circle class="pt${mine ? "" : " ring"}" cx="${px(r.p).toFixed(1)}" cy="${py(r.p).toFixed(1)}" r="${((4.5 + 11 * Math.sqrt(r.v / most(mine ? roster : other))) * narrow).toFixed(1)}"${mine ? ` fill="${color(r.p)}"` : ""} stroke-width="${((mine ? 1.5 : 2.5) * narrow).toFixed(1)}" opacity=".9"><title>${esc(r.p.name)}: ${r.v} shots for the ${esc(nick(mine ? t : o))}. ${esc(r.p.tags[0])}</title></circle></a>`;
      return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Players of the ${esc(t.name)}${o ? ` and the ${esc(full(o))}` : ""} on the player map. A larger dot is more shots.">${axes([0, 0, W, H], narrow)}${grey(narrow)}
        ${other.map((r) => dot(r, false)).join("")}${roster.map((r) => dot(r, true)).join("")}
        ${o ? square(o, "team-b", 9, narrow) : ""}${square(t, "team-mark", 9, narrow)}
        ${Object.entries(at).map(([i, q]) => text(q, short(roster[i].p.name), narrow)).join("")}</svg>`;
    }
    const list = cross ? [...teams, o] : teams, pts = list.map((q) => [px(q), py(q)]), xa = pts.map((q) => q[0]), ya = pts.map((q) => q[1]);
    const w = Math.max(W * .15, (Math.max(...xa) - Math.min(...xa)) * 1.5, (Math.max(...ya) - Math.min(...ya)) * 1.5 * W / H), u = w / W * narrow, me = list.indexOf(t), them = list.indexOf(o);
    const at = place(pts, [me, them, ...list.keys()].filter((i, k, a) => i >= 0 && a.indexOf(i) === k), u, 40);
    const box = [(Math.min(...xa) + Math.max(...xa) - w) / 2, (Math.min(...ya) + Math.max(...ya) - w * H / W) / 2, w, w * H / W];
    return `<svg viewBox="${box.map((v) => v.toFixed(1)).join(" ")}" role="img" aria-label="The 30 teams on the player map, close-up.">${axes(box, narrow)}${grey(u)}
      ${list.map((q, i) => square(q, i === me ? "team-mark" : i === them ? "team-b" : "team-other", i === me || i === them ? 9 : 6.5, u, old(q) ? null : link(q, q === o ? null : o))).join("")}
      ${Object.entries(at).map(([i, q]) => text(q, nick(list[i]), u)).join("")}</svg>`;
  }

  // profile mix: the share of a team's shots that players of each profile took. Only players with a card count.
  const tagOf = (id) => (byId.get(id) ? byId.get(id).tags[0] : null);
  const mixOf = (q) => { const m = {}; q.roster.forEach((r) => { const g = old(q) ? r.tag : tagOf(r[0]); if (g) m[g] = (m[g] || 0) + (old(q) ? r.v : r[1]); }); return m; };
  const all = teams.map(mixOf), lgShots = sum(all.map((m) => sum(Object.values(m))));
  const part = (q, g) => 100 * (mixOf(q)[g] || 0) / sum(Object.values(mixOf(q)));
  const who = (q, g) => (old(q) ? q.roster.filter((r) => r.tag === g).slice(0, 3).map((r) => `<a href="#/players?p=${r.id}&s=${q.season}">${esc(r.name)}</a>`)
    : q.roster.filter(([id]) => tagOf(id) === g).slice(0, 3).map(([id]) => `${mini(byId.get(id))}<a href="#/players?p=${id}">${esc(byId.get(id).name)}</a>`)).join(", ");
  const bars = TAGS.map((g) => ({ g, a: part(t, g), b: o ? part(o, g) : null, lg: 100 * sum(all.map((m) => m[g] || 0)) / lgShots }));
  const top = Math.max(40, ...bars.map((b) => Math.max(b.a, b.b || 0, b.lg)));
  const gaps = [...bars].sort((p, q) => (q.a - (o ? q.b : q.lg)) - (p.a - (o ? p.b : p.lg))), more = gaps[0], less = gaps[gaps.length - 1];

  root.innerHTML = `
  <section class="teams">
    <div class="find"><label class="label" for="tpick">Team</label>
      <select id="tpick">${teams.map((q) => `<option${q === t ? " selected" : ""}>${esc(q.name)}</option>`).join("")}</select>
      <label class="label" for="tvs" style="margin-left:10px">Compare with</label>
      <select id="tvs"><option value="">The league average</option>
        ${champs.length ? `<optgroup label="NBA champions, regular season">${[...champs].reverse().map((q) => `<option value="${key(q)}"${q === o ? " selected" : ""}>${esc(full(q))}</option>`).join("")}</optgroup>` : ""}
        <optgroup label="Current teams">${teams.filter((q) => q !== t).map((q) => `<option${q === o ? " selected" : ""}>${esc(q.name)}</option>`).join("")}</optgroup></select></div>
    <div class="deck">
      <div class="team-court">
        <div class="label" style="margin-bottom:8px">Fig. 1 / Where the team shoots, and how well</div>
        ${o ? `<div class="switch" style="margin-bottom:8px"><button data-side="a" aria-pressed="true">${esc(t.name)}</button><button data-side="b" aria-pressed="false">${esc(full(o))}</button></div>` : ""}
        <div id="tcourt"></div>
        <p class="small" style="margin-top:8px">Darker = more shots. Each label is the team's eFG against the league in that zone, in points: <b class="up">+ above</b>, <b class="down">- below</b>, white = close to the league. eFG% = field goal % with extra credit for threes. Each square is 5 feet. Point at a square for its numbers.</p>
      </div>
      <div class="side">
        <h2 class="title">${badge(t.name)}${esc(t.name)}${o ? ` and ${badge(o.name)}${esc(full(o))}` : ""}</h2>
        <p>${[t, o].filter(Boolean).map((q) => `${o ? `${esc(nick(q))}: ` : ""}${q.fga} shots in ${old(q) ? `the ${span(q.season)} regular season` : when}, eFG ${q.eff.efg.toFixed(1)}%`).join(". ")}. League eFG ${cross ? `${lgAll.toFixed(1)}% now, ${o.league.efg.toFixed(1)}% in ${span(o.season)}` : `${lgAll.toFixed(1)}%`}.</p>
        <div class="label" style="margin:16px 0 8px">Fig. 2 / Shot choice and shot making, in points per 100 shots</div>
        ${ladder(t, A)}${o ? ladder(o, B) : ""}
        <p class="small">Points are from field goals only; free throws are not counted.</p>
        ${table}
      </div>
    </div>
    <div class="deck">
    <div class="team-map">
      <div class="label" style="margin-bottom:8px">Fig. 3 / The team${o ? "s" : ""} on the player map</div>
      <div class="switch"><button data-view="roster" aria-pressed="${view === "roster"}">${o ? "Their" : "Its"} players</button><button data-view="teams" aria-pressed="${view === "teams"}">All 30 teams, close-up</button></div>
      <div class="plot" id="tmap" style="margin-top:8px"></div>
      <p class="small" id="tnote" style="margin-top:8px"></p>
    </div>
    <div class="team-mix">
      <div class="label" style="margin-bottom:10px">Fig. 4 / Profile mix: who takes the team's shots</div>
      ${bars.map((b) => `<div class="mixrow"><div><span>${esc(b.g)}</span><em>${o ? `${esc(nick(t))} ${Math.round(b.a)}%, ${esc(nick(o))} ${Math.round(b.b)}%` : `${Math.round(b.a)}%`} (league ${Math.round(b.lg)}%)</em></div>
        <div class="mixbar${o ? " two" : ""}"><i style="width:${(100 * b.a / top).toFixed(1)}%"></i>${o ? `<i class="b" style="width:${(100 * b.b / top).toFixed(1)}%"></i>` : ""}<b style="left:${(100 * b.lg / top).toFixed(1)}%"></b></div>
        <small>${o ? `${esc(nick(t))}: ${who(t, b.g) || "none"}<br>${esc(nick(o))}: ${who(o, b.g) || "none"}` : who(t, b.g)}</small></div>`).join("")}
      <p class="small" style="margin-top:10px">${o ? `Dark bar = the ${esc(nick(t))}. Yellow bar = the ${esc(nick(o))}.` : "Bar = the share of the team's shots that players with this profile took."} Red mark = the league average.
        ${o ? `Largest gaps: ${esc(more.g.toLowerCase())} (the ${esc(nick(t))} ${signed(more.a - more.b)} points), ${esc(less.g.toLowerCase())} (the ${esc(nick(o))} ${signed(less.b - less.a)} points).`
          : `More than the league: ${esc(more.g.toLowerCase())} (${signed(more.a - more.lg)} points). Less than the league: ${esc(less.g.toLowerCase())} (${signed(less.a - less.lg)} points).`}
        A profile is the first tag on a player's card.${cross ? ` For the ${esc(nick(o))}, only players with ${meta.min_attempts} or more shots in that season count.` : ""}</p>
    </div>
    </div>
    <div class="add">
      <div class="label" style="margin-bottom:6px">Fig. 5 / Add a player: what changes for the ${esc(nick(t))}</div>
      <p class="small">A what-if, not a forecast. It shows what changes if a player joins this team and takes a share of its shots. It does not say the move is good: it looks at shots only, not at defense, passing or contracts.</p>
      <div class="find" style="margin:10px 0">
        <input id="addfind" type="search" list="addnames" placeholder="Pick a player from another team" aria-label="Pick a player from another team" autocomplete="off">
        <datalist id="addnames">${players.filter((p) => p.team !== t.name && p.card !== "position").map((p) => `<option value="${esc(p.name)}">`).join("")}</datalist>
        <label class="role">His share of the team's shots <input id="addrole" type="range" min="5" max="30" step="1" value="${role}"> <b id="addpct">${role}%</b></label>
        <div class="switch"><button data-need="weak" aria-pressed="${needKind === "weak"}">Fix weak zones</button><button data-need="empty" aria-pressed="${needKind === "empty"}">Fill empty zones</button></div>
      </div>
      <div id="addout"></div>
    </div>
  </section>`;

  // What changes if one more player takes a share of this team's shots. His shots come from his own zones. He keeps CARRY of his shot-making edge.
  function added() {
    const p = byId.get(addId), box = root.querySelector("#addout");
    if (!p || p.team === t.name) { box.innerHTML = `<p class="small">Pick a player to see the change.</p>`; return; }
    const w = role / 100, ps = p.zones.share.map((v) => v / sum(p.zones.share)), edge = p.eff && p.eff.efg !== null ? CARRY * (p.eff.efg - p.eff.xefg) : 0;
    const share = A.share, e = A.rows.map((r) => r.e), after = share.map((v, k) => (1 - w) * v + w * ps[k]), pts = share.map((v, k) => (1 - w) * v * e[k] + w * ps[k] * (lgEfg[k] + edge));
    const x0 = sum(share.map((v, k) => v * lgEfg[k])), e0 = sum(share.map((v, k) => v * e[k])), x1 = sum(after.map((v, k) => v * lgEfg[k])), e1 = sum(pts);
    const lgShare = lgAtt.map((v) => v / sum(lgAtt)), need = share.map((v, k) => (needKind === "weak" ? v * Math.max(0, lgEfg[k] - e[k]) : Math.max(0, lgShare[k] - v))), top = Math.max(...need);
    const score = top > 0 ? Math.round(100 * sum(ps.map((v, k) => v * need[k])) / top) : null, target = need.indexOf(top), his = ps.indexOf(Math.max(...ps));
    const mate = roster.filter((r) => r.p.card !== "position").sort((a, b) => Math.hypot(a.p.x - p.x, a.p.y - p.y) - Math.hypot(b.p.x - p.x, b.p.y - p.y))[0];
    const dx = p.x - t.x, dy = p.y - t.y, way = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "toward the rim" : "toward jump shots") : (dy > 0 ? "toward rim and corner shots" : "toward floaters and midrange shots");
    const chip = (v) => (Math.abs(v) < .05 ? "0.0" : `<span class="${v > 0 ? "up" : "down"}">${signed(v)}</span>`);
    const tagNow = bars.find((b) => b.g === p.tags[0]), zone = (k) => ZONE_NAME[meta.zones[k]].toLowerCase();
    box.innerHTML = `
      <div class="strip">
        <div><b>${score === null ? "none" : score}</b>${score === null ? (needKind === "weak" ? "This team has no zone under the league" : "This team has no zone it uses less than the league") : `Complement score, 0 to 100<small>${needKind === "weak" ? `100 = all his shots come from the team's weakest zone (${zone(target)})` : `100 = all his shots come from the zone the team uses least against the league (${zone(target)})`}</small>`}</div>
        <div><b>${(2 * e0).toFixed(1)} to ${(2 * e1).toFixed(1)}</b>Team points per 100 shots<small>${chip(2 * (x1 - x0))} shot choice, ${chip(2 * ((e1 - x1) - (e0 - x0)))} shot making</small></div>
        <div><b>${tagNow ? `${Math.round(tagNow.a)}% to ${Math.round((1 - w) * tagNow.a + w * 100)}%` : esc(p.tags[0])}</b>Team shots from ${esc(p.tags[0].toLowerCase())} players<small>${marks(p)}${esc(p.name)} is a ${esc(p.tags[0].toLowerCase())} player</small></div>
      </div>
      <table class="eff"><tr><th>Zone</th><th>His shots</th><th>Team share now</th><th>With him</th><th>Team eFG now</th><th>With him</th></tr>
        ${meta.zones.map((z, k) => `<tr><td>${ZONE_NAME[z]}</td><td>${Math.round(ps[k] * 100)}%</td><td>${Math.round(share[k] * 100)}%</td><td>${Math.round(after[k] * 100)}%</td><td>${e[k].toFixed(1)}%</td><td>${(pts[k] / after[k]).toFixed(1)}%</td></tr>`).join("")}</table>
      <p class="small">Most of his shots: ${zone(his)} (${Math.round(ps[his] * 100)}%). ${mate ? `The ${esc(nick(t))} player who shoots most like him: ${mini(mate.p)}<a href="#/players?p=${mate.p.id}">${esc(mate.p.name)}</a>. ` : ""}With him, the team as a whole moves a little ${way}.</p>
      <p class="small">How this is worked out: he takes ${role}% of the team's shots from his own spots, and the other players share the rest as they do now. Players who changed team in past seasons shifted their shot spots about 20% more than players who stayed, and kept about half of their shot-making edge. So this view counts ${Math.round(CARRY * 100)}% of his edge.</p>`;
  }

  let shown = t;
  const court = () => {
    root.querySelector("#tcourt").innerHTML = courtSvg(shown, lgOf(shown), meta, full(shown), false, (shown === t ? A : B).rows.map((r) => r.clear));
    root.querySelectorAll("[data-side]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.side === "b") === (shown === o))));
  };
  const show = () => {
    root.querySelector("#tmap").innerHTML = chart();
    root.querySelector("#tnote").textContent = view === "roster"
      ? `Colored dots: players who took shots for ${o ? `the ${nick(t)}` : "this team"}. ${o ? `Open rings: players of the ${nick(o)}. ` : ""}A larger dot = more shots. The dark square = ${o ? `the ${nick(t)}` : "the team"}, all its shots as one point${o ? `; the yellow square = the ${nick(o)}` : ""}. Grey dots: all current players. Dashed lines: the middle player in each direction. Click a player to open his card.`
      : `Each square is a team, all its shots as one point. Dark = ${o ? `the ${nick(t)}, yellow = the ${nick(o)}` : "this team"}. This is a close-up: teams are much closer to each other than players are. Dashed lines: the middle player in each direction. Click a team to open it.`;
    root.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === view)));
  };
  courtHover(root.querySelector(".team-court"), () => [shown, lgOf(shown), true]);
  root.querySelector("#tpick").addEventListener("change", (e) => { location.hash = link({ name: e.target.value }, o && key(o) !== e.target.value ? o : null); });
  root.querySelector("#tvs").addEventListener("change", (e) => { location.hash = link(t, e.target.value || null); });
  root.querySelector(".teams").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.view) { view = b.dataset.view; show(); }
    else if (b.dataset.side) { shown = b.dataset.side === "b" ? o : t; court(); }
    else if (b.dataset.need) { needKind = b.dataset.need; root.querySelectorAll("[data-need]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.need === needKind))); added(); }
  });
  root.querySelector("#addfind").addEventListener("change", (e) => {
    const q = fold(e.target.value.trim()), pool = players.filter((p) => p.team !== t.name && p.card !== "position"), hit = q && (pool.find((p) => fold(p.name) === q) || pool.find((p) => fold(p.name).includes(q)));
    if (!hit) return;
    const home = teams.find((x) => x.name === hit.team), mine = home && home.roster.find(([id]) => id === hit.id);
    addId = hit.id;
    role = Math.max(5, Math.min(30, Math.round(100 * (mine ? mine[1] / home.fga : .15))));          // start from his share of his own team's shots
    root.querySelector("#addrole").value = role;
    root.querySelector("#addpct").textContent = `${role}%`;
    added();
  });
  root.querySelector("#addrole").addEventListener("input", (e) => { role = Number(e.target.value); root.querySelector("#addpct").textContent = `${role}%`; added(); });
  added();
  court();
  show();
}
