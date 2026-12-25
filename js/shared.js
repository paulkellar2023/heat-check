// Heat Check. Pieces that more than one screen uses: words for a profile, the shot map, and the past seasons.
import { esc } from "./app.js?v=1225-1930";

export const NX = 25, NY = 20;
// The court picture uses 5-foot squares. The model keeps its 2-foot cells; this is for the picture and the pointer text only.
export const GX = 10, GY = 8, MIN_SPOT = 20;
const part = (n, g) => Array.from({ length: n }, (_, c) => { const s = n / g, a = Math.floor(c / s), cut = Math.min(c + 1, (a + 1) * s) - c; return cut > .999 ? [[a, 1]] : [[a, cut], [a + 1, 1 - cut]]; });
const PX = part(NX, GX), PY = part(NY, GY);
const each = (map, f) => map.forEach((v, j) => PY[Math.floor(j / NX)].forEach(([r, wr]) => PX[j % NX].forEach(([c, wc]) => f(r * GX + c, v * wr * wc, j))));
export function coarse(map) {
  const out = new Array(GX * GY).fill(0);
  each(map, (i, v) => { out[i] += v; });
  return out;
}
// zone of each 2-foot cell, by its center: the same rule as zone_of in build.py
const ZCELL = Array.from({ length: NX * NY }, (_, j) => {
  const x = (j % NX + .5) * 2 - 25, y = (Math.floor(j / NX) + .5) * 2 - 5, d = Math.hypot(x, y), three = (Math.abs(x) >= 22 && y <= 8.95) || d >= 23.75;
  return d < 4 ? 0 : d < 14 ? 1 : !three ? 2 : y <= 8.95 ? 3 : 4;
});
// Dot color shows the place on axis 1 only: amber = rim side, blue = jump-shooter side. No color means good or bad here.
export const mix = (t) => "rgb(" + [214, 128, 10].map((v, i) => Math.round(v + ([36, 86, 166][i] - v) * t)).join(",") + ")";
export const fold = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const short = (name) => name.split(" ").slice(1).join(" ") || name;
export const signed = (v) => (v > 0 ? "+" : "") + v.toFixed(1);
export const whole = (v) => (v > 0 ? "+" : "") + v;
export const span = (y) => `${y}-${String(y + 1).slice(2)}`;
export const COME = { rim: "come at the rim", short: "come from short range (4 to 14 feet)", mid: "come from midrange", corner3: "are corner threes", above3: "are threes from above the break" };
export const FEW = { rim: "shots at the rim", short: "short-range shots", mid: "midrange shots", corner3: "corner threes", above3: "threes from above the break" };
export const ZONE_NAME = { rim: "At the rim", short: "Short range", mid: "Midrange", corner3: "Corner three", above3: "Above-the-break three" };
export const SPOTS = { rim: [[12.5, 4.4]], short: [[12.5, 7.4]], mid: [[12.5, 11.2]], corner3: [[2.1, 5.2], [22.9, 5.2]], above3: [[12.5, 16.4]] };
export const guarded = (pct) => pct >= 80 ? "he took the other team's main scorers" : pct >= 60 ? "he often took strong scorers" : pct >= 40 ? "he took average scorers"
  : pct >= 20 ? "he mostly took lesser scorers" : "his team kept him away from the main scorers";
// Axis names and median lines for a chart of the player map. v = the viewBox, u = the size of one screen unit, mid = the place of the median current player.
export function axesSvg(v, u, mid, brief) {
  const [x, y, w, h] = v, n = (a) => a.toFixed(1);
  const word = (s, ax, ay, anchor, turn) => `<text class="ax-text" x="${n(ax)}" y="${n(ay)}" text-anchor="${anchor}" font-size="${n(14 * u)}" stroke-width="${n(4 * u)}"${turn ? ` transform="rotate(-90 ${n(ax)} ${n(ay)})"` : ""}>${s}</text>`;
  const line = (x1, y1, x2, y2) => `<line class="mid" x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke-width="${n(1.5 * u)}" stroke-dasharray="${n(6 * u)} ${n(6 * u)}"/>`;
  return line(mid[0], y, mid[0], y + h) + line(x, mid[1], x + w, mid[1])
    + word("&larr; JUMP SHOOTERS", x + 34 * u, y + h - 10 * u, "start") + word("RIM FINISHERS &rarr;", x + w - 10 * u, y + h - 10 * u, "end")
    + word(brief ? "&larr; IN-BETWEEN" : "&larr; IN-BETWEEN GAME", x + 17 * u, y + h - 34 * u, "start", true) + word(brief ? "RIM + CORNERS &rarr;" : "RIM AND CORNERS ONLY &rarr;", x + 17 * u, y + 10 * u, "end", true);
}
export const middle = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

const gapWords = (e) => (Math.abs(e.efg - e.xefg) < .05 ? "the same as" : `${Math.abs(e.efg - e.xefg).toFixed(1)} points ${e.efg > e.xefg ? "better" : "worse"} than`);
export let past = null;                                             // the loaded history file

// Offense in words: his place on axis 1, his strongest and weakest zone, and his eFG against his shot spots.
export function offense(p, zones, xr) {
  const side = xr <= 20 ? "far on the jump-shooter side" : xr <= 40 ? "on the jump-shooter side" : xr < 60 ? "near the middle" : xr < 80 ? "on the rim side" : "far on the rim side";
  const z = p.zones, by = z.pct.map((_, k) => k).sort((a, b) => z.pct[b] - z.pct[a]), hi = by[0], lo = by[4], e = p.eff;
  const out = [`He sits ${side} of the map.`];
  out.push(`${z.share[hi]}% of his shots ${COME[zones[hi]]}${z.pct[hi] >= 60 ? `, more than ${Math.min(z.pct[hi], 99)}% of players` : ""}.`);
  if (z.pct[lo] <= 40) out.push(`He takes few ${FEW[zones[lo]]} (${z.share[lo]}% of his shots).`);
  out.push(`Threes are ${z.share[3] + z.share[4]}% of his shots.`);
  if (e && e.efg !== null) out.push(`His eFG is ${e.efg.toFixed(1)}%: ${gapWords(e)} an average shooter would get from the same spots.`);
  return out.join(" ");
}

// How he plays, from play-by-play: the numbers of meta.style, each with his place among the players with a card. Play-by-play has no screens and no movement without the ball.
const STYLE_UNIT = { "shots off a pass": "% of his makes", passing: " assists per 100 shots", "free throws": " free throws per 100 shots" };
export function styleHtml(p, meta) {
  if (!meta.style || !p.style || p.style.share.length !== meta.style.length) return "";
  const rows = meta.style.map((name, i) => ({ name, v: p.style.share[i], pct: p.style.pct[i] })).filter((r) => r.v !== null && r.pct !== null);
  const hi = rows.filter((r) => r.pct >= 80).sort((a, b) => b.pct - a.pct).slice(0, 3), lo = rows.filter((r) => r.pct <= 20).sort((a, b) => a.pct - b.pct).slice(0, 2);
  const words = (hi.length ? `More than most players: ${hi.map((r) => r.name).join(", ")}. ` : "") + (lo.length ? `Less than most: ${lo.map((r) => r.name).join(", ")}.` : "") || "He is near the middle of the league in each of these.";
  const top = p.role ? rows.find((r) => (meta.role_names || {})[r.name] === p.role) || [...rows].sort((a, b) => b.pct - a.pct)[0] : null;      // the number that gives his role
  return `${top ? `<p><b>Role: ${esc(p.role)}.</b> Of the play-style numbers that give a role, ${esc(top.name)} is where he stands highest: more than ${Math.min(top.pct, 99)}% of players.</p>` : ""}<p>${esc(words)}</p>
    <div class="style-rows">${rows.map((r) => `<div class="zrow"><span>${esc(r.name[0].toUpperCase() + r.name.slice(1))}</span><div class="track"><b style="left:${Math.min(r.pct, 99)}%"></b></div><em>${r.v}${STYLE_UNIT[r.name] || "% of his shots"}</em></div>`).join("")}</div>`;
}

// The chips under the profile name: the role first (teal), then the other shot tags.
export const chips = (p, more, meta) => (p.role || more.length ? `<div class="chips">${p.role ? `<span class="role" title="Role: the play-style number where he stands highest, if he is in the top fifth of players. A player needs ${meta.role_min} shots this season.">Role: ${esc(p.role)}</span>` : ""}${more.map((t) => `<span title="A tag means that zone's share of his shots is in the top fifth of the league.">${esc(t)}</span>`).join("")}</div>` : "");

// A short note about the player, written by a language model from the numbers of the build. Nothing if he has no note.
export const noteHtml = (p, notes) => (notes && notes[p.id] ? `<p class="ainote">${esc(notes[p.id])}<small>Written by a language model from the numbers on this page. It can be wrong.</small></p>` : "");

// The front of a player's trading card. when = the season label, tone = the color of the card.
export function frontHtml(p, lg, meta, when, tone) {
  const names = [...(p.three_and_d ? ["3 and D"] : []), ...p.tags], e = p.eff && p.eff.efg !== null ? p.eff : null;
  return `<div class="face front" style="--tone:${tone}">
        <div class="band"><span>Heat Check</span><span>${when}</span></div>
        <div class="art">${courtSvg(p, lg, meta, p.name)}</div>
        <div class="ribbons"><div class="ribbon">${esc(names[0])}</div>${p.role ? `<div class="ribbon role">${esc(p.role)}</div>` : ""}</div>
        <div class="strip"><div><b>${p.fga}</b>shots</div>${e ? `<div><b>${e.efg.toFixed(1)}</b>eFG%</div><div><b>${signed(e.efg - e.xefg)}</b>vs. an average shooter</div>` : ""}</div>
        <div class="plate"><div class="pname">${esc(p.name)}</div><div class="pteam">${badge(p.team)}${esc(p.team || "")}</div></div>
      </div>`;
}

// A drawn mark next to a name: the team's three-letter code in two of its colors. A plain label, not a logo. Key = the last word of the team name.
const TEAMS = { Hawks: ["ATL", "#C8102E", "#FDB927"], Celtics: ["BOS", "#007A33", "#BA9653"], Nets: ["BKN", "#000000", "#FFFFFF"], Hornets: ["CHA", "#1D1160", "#00788C"], Bulls: ["CHI", "#CE1141", "#000000"],
  Cavaliers: ["CLE", "#860038", "#FDBB30"], Mavericks: ["DAL", "#00538C", "#B8C4CA"], Nuggets: ["DEN", "#0E2240", "#FEC524"], Pistons: ["DET", "#C8102E", "#1D42BA"], Warriors: ["GSW", "#1D428A", "#FFC72C"],
  Rockets: ["HOU", "#CE1141", "#C4CED4"], Pacers: ["IND", "#002D62", "#FDBB30"], Clippers: ["LAC", "#C8102E", "#1D428A"], Lakers: ["LAL", "#552583", "#FDB927"], Grizzlies: ["MEM", "#5D76A9", "#12173F"],
  Heat: ["MIA", "#98002E", "#F9A01B"], Bucks: ["MIL", "#00471B", "#EEE1C6"], Timberwolves: ["MIN", "#0C2340", "#78BE20"], Pelicans: ["NOP", "#0C2340", "#B4975A"], Knicks: ["NYK", "#006BB6", "#F58426"],
  Thunder: ["OKC", "#007AC1", "#EF3B24"], Magic: ["ORL", "#0077C0", "#C4CED4"], "76ers": ["PHI", "#006BB6", "#ED174C"], Suns: ["PHX", "#1D1160", "#E56020"], Blazers: ["POR", "#E03A3E", "#000000"],
  Kings: ["SAC", "#5A2D81", "#63727A"], Spurs: ["SAS", "#000000", "#C4CED4"], Raptors: ["TOR", "#CE1141", "#000000"], Jazz: ["UTA", "#002B5C", "#F9A01B"], Wizards: ["WAS", "#002B5C", "#E31837"] };
export function badge(team) {
  if (!team) return "";
  const k = Object.keys(TEAMS).find((m) => team.endsWith(m)), [code, a, b] = k ? TEAMS[k] : [team.replace(/[^A-Z0-9]/g, "").slice(0, 3) || "?", "#1B1F3B", "#F2B134"];
  const lum = [1, 3, 5].reduce((s, i, n) => s + parseInt(a.slice(i, i + 2), 16) * [.299, .587, .114][n], 0);
  return `<abbr class="tbadge" style="background:${a};border-color:${b};color:${lum > 150 ? "#1B1F3B" : "#fff"}" title="${esc(team)}">${code}</abbr>`;
}
export const marks = (p) => (p ? badge(p.team) : "");

// "Same stats" twins: one line of numbers per game, for example "26.5 PTS, 3.0 REB". The last number of a line is FG%.
export const statLine = (v, meta) => v.map((x, i) => (x === null ? "" : `${x.toFixed(1)} ${meta.stat_names[i]}`)).filter(Boolean).join(", ");
// The note under a "Same stats" list. none = the list is empty, old = the card is a past season.
export const statNote = (meta, none, old) => `${none ? (old ? "The stats list is for this season's cards only. " : `He needs ${meta.stat_gate[0]} games and ${meta.stat_gate[1]} minutes a game for this list. `) : ""}Same stats: the players whose numbers per game are most alike in points, rebounds, assists, threes made and free throws made. This list uses no shot map and no model. FG% is shown but not used: it was not steady enough between odd and even games. 100% = identical, 0% = as far apart as the two most different players this season.`;

// The shots he set up last season: where his teammates scored off his passes. The model reads this map as it reads a shot map (spike20).
// The map follows the team more than the passer (spike21), so the data file has it only for a passer who is still on that team.
export function createdHtml(p, players) {
  const c = p.created;
  if (!c) return "";
  const like = c.twins.map((t) => players.find((q) => q.id === t.id)).filter(Boolean).map((q) => `${badge(q.team)}<a href="#/players?p=${q.id}">${esc(q.name)}</a>`).join(", ");
  return `<p>Where his teammates scored off his passes for the ${esc(c.team)} in ${span(c.season)}: ${c.n} assisted shots.${like ? ` Passers who set up the most similar shots that season: ${like}.` : ""}</p>
    <div class="setup-map">${courtSvg({ attempts_map: c.map }, null, null, `the shots ${p.name} set up`, true).replace('<div class="tip" id="spot" hidden></div>', "")}</div>
    <p class="small">Darker = more of the shots he set up. The model reads this map as it reads a shot map. The map depends on his teammates, so it shows only while he is on the same team.</p>`;
}

// Defense in words, from last season's matchup data: who he guarded, and for guards and forwards how well.
export function defense(p) {
  const d = p.defense, group = { G: "guards", F: "forwards", C: "centers" };
  const cap = (t) => t[0].toUpperCase() + t.slice(1);
  const who = `He guarded guards on ${d.mix[0]}% of his possessions, forwards on ${d.mix[1]}% and centers on ${d.mix[2]}%.`
    + (d.most.length ? ` The players he guarded most: ${d.most.map(esc).join(", ")}.` : "")
    + ` By shot profile, his opponents were ${d.types.map(([t, v]) => `${v}% ${esc(t.toLowerCase())}${t.endsWith("er") ? "s" : ""}`).join(", ")}.`
    + (d.load_pct === null ? "" : ` ${cap(guarded(d.load_pct))}: tougher assignments than ${Math.min(d.load_pct, 99)}% of defenders.`)
    + (p.three_and_d ? " With his three-point tag, that is a 3 and D role." : "");
  const line = (x, what) => `${Math.abs(x.v).toFixed(1)} ${x.v >= 0 ? "fewer" : "more"} ${what} per 100 possessions than usual (better than ${x.pct}% of ${group[d.pos]})`;
  return `<p><b>Who he guarded on defense:</b> ${who}</p>`
    + (d.stop ? `<p><b>How well he defended:</b> when he was the defender, his opponents scored ${line(d.stop, "points")}, and took ${line(d.deny3, "three-point shots")}.</p>` : "");
}

// How his offense changed against the season before: profile name, zone shares (5 points or more), the network's reading.
export function change(p, zones) {
  const moves = zones.map((z, k) => [FEW[z], p.zone_change[k]]).filter(([, v]) => Math.abs(v) >= 5).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const tag = !p.last_tag ? "" : p.last_tag === p.tags[0] ? `Same profile as last season (${p.last_tag}). ` : `His profile changed from ${p.last_tag} to ${p.tags[0]}. `;
  const moved = moves.length ? "As a share of his shots: " + moves.map(([t, v]) => `${t} ${v > 0 ? "up" : "down"} ${Math.abs(v)} points`).join(", ") + "." : "He shoots from about the same places as last season.";
  return `<p>${esc(tag + moved)}${p.drift && p.drift.notable ? ` The model also sees a real change in how he shoots: ${p.drift.ratio}x his normal game-to-game swing.` : ""}</p>`;
}

export async function loadPast() {
  if (past) return past;
  const r = await fetch("site_data/history.json", { cache: "no-cache" });
  if (!r.ok) throw new Error(`history.json: HTTP ${r.status}`);
  const h = await r.json();
  h.byKey = new Map(h.players.map((p) => [`${p.id}-${p.season}`, p]));
  return (past = h);
}

// A past season keeps its maps as packed bytes. Unpack them on first use.
export function unpack(p) {
  if (!p.attempts_map) {
    const bytes = (s) => Array.from(atob(s), (c) => c.charCodeAt(0) / 255 * p.peak);
    p.attempts_map = bytes(p.att);
    p.made_map = bytes(p.made);
  }
  return p;
}

// Shot map. Shading = where he shoots. Each zone label = his eFG against the league there, in points.
export function courtSvg(p, lg, meta, label, plain, sure) {
  const map = coarse(p.attempts_map), peak = Math.max(...map), e = plain ? null : p.eff, side = NX / GX;
  const cells = map.map((v, i) => v > peak / 400 ? `<rect data-i="${i}" x="${i % GX * side}" y="${Math.floor(i / GX) * side}" width="${side + .02}" height="${side + .02}" fill="#1B1F3B" opacity="${(.75 * Math.sqrt(v / peak)).toFixed(2)}"/>` : "").join("");
  const badges = !e ? "" : meta.zones.map((z, k) => {
    if (e.zone_att[k] < 20) return "";
    const d = e.zone_efg[k] - lg.league_zone_efg[k], w = z.endsWith("3") ? 1.5 : 1, hit = e.zone_efg[k] / 100 / w;
    const clear = sure ? sure[k] : Math.abs(d) >= 2 * 100 * w * Math.sqrt(hit * (1 - hit) / e.zone_att[k]);       // beyond 2 standard errors of his make rate there
    const cls = !clear ? "even" : d >= 1 ? "up" : d <= -1 ? "down" : "even";
    return SPOTS[z].map(([x, y]) => `<g class="badge ${cls}"><rect x="${x - 1.9}" y="${y - .85}" width="3.8" height="1.7" rx=".85"/><text x="${x}" y="${y + .42}">${signed(d)}</text></g>`).join("");
  }).join("");
  return `<div class="court-wrap"><svg class="court" viewBox="0 0 ${NX} ${NY}" role="img" aria-label="Shot map${label ? " of " + esc(label) : ""}.">${cells}
    <path class="line" d="M1.5 0V6.97A11.875 11.875 0 0 0 23.5 6.97V0M8.5 0V9.5H16.5V0M10.5 1.9H14.5"/>
    <circle class="line" cx="12.5" cy="9.5" r="3"/><circle class="line" cx="12.5" cy="2.5" r=".45" style="fill:#fff;stroke-width:.18"/>${badges}</svg>
    <div class="tip" id="spot" hidden></div></div>`;
}

// What one 5-foot square says, in words. A make rate shows only with MIN_SPOT shots in the square. With fewer, the text gives the numbers of the zone, if the zone has enough shots.
// The league rate is for the same places in the square, weighted by where he shot.
export function spotText(p, i, lgn, team) {
  let v = 0, made = 0, lg = 0;
  const zone = [0, 0, 0, 0, 0];
  each(p.attempts_map, (q, a, j) => { if (q === i) { v += a; made += a * p.made_map[j] / (p.attempts_map[j] || 1); lg += a * lgn.league_fg_map[j] / 1000; zone[ZCELL[j]] += a; } });
  const shots = v / 10000 * p.fga, count = team || p.card === "standard" ? ` (about ${Math.max(1, Math.round(shots))} shots)` : "";
  const start = `This square: ${(v / 100).toFixed(1)}% of ${team ? "its" : "his"} shots${count}.`;
  if (shots >= MIN_SPOT) return `${start} ${team ? "It" : "He"} made ${Math.round(100 * made / v)}%. League from the same places: ${Math.round(100 * lg / v)}%.`;
  const k = zone.indexOf(Math.max(...zone)), z = Object.keys(ZONE_NAME)[k], e = p.eff;
  return start + (e && e.zone_att[k] >= MIN_SPOT ? ` ${ZONE_NAME[z]} zone: eFG ${e.zone_efg[k].toFixed(1)}% on ${e.zone_att[k]} shots (league ${lgn.league_zone_efg[k].toFixed(1)}%).` : "");
}

export function effHtml(p, lg, meta) {
  const e = p.eff, rows = meta.zones.map((z, k) => {
    const few = e.zone_att[k] < 20, d = few ? null : e.zone_efg[k] - lg.league_zone_efg[k];
    return `<tr><td>${ZONE_NAME[z]}</td><td>${e.zone_att[k]}</td><td>${few ? "few shots" : e.zone_efg[k].toFixed(1) + "%"}</td><td>${lg.league_zone_efg[k].toFixed(1)}%</td><td class="${d === null ? "" : d >= 1 ? "up" : d <= -1 ? "down" : ""}">${d === null ? "" : signed(d)}</td></tr>`;
  }).join("");
  return `<p class="small">His eFG is <b>${e.efg.toFixed(1)}%</b>. An average shooter would get ${e.xefg.toFixed(1)}% from the same spots. His is <b>${gapWords(e).replace(" than", "").replace(" as", "")}</b>.${e.ts === null ? "" : ` True shooting, which adds free throws: ${e.ts.toFixed(1)}% (league ${meta.league_ts.toFixed(1)}%).`}</p>
    <details><summary>Zone table</summary><table class="eff"><tr><th>${p.season !== undefined ? span(p.season) : "This season"}</th><th>Shots</th><th>eFG</th><th>League</th><th></th></tr>${rows}</table></details>`;
}


export const COURT_NOTE = `<p class="small">Darker = more shots. Each label is his eFG% against the league in that zone, in points: <b class="up">+ above</b>, <b class="down">- below</b>. A white label means the gap is small enough to be luck. eFG% = field goal % with extra credit for threes. Each square is 5 feet. Point at a square for its numbers.</p>`;

// Shows the numbers of one court cell when the pointer is over it. "get" returns the card and its league numbers.
export function courtHover(box, get) {
  box.addEventListener("mouseover", (e) => {
    const i = e.target.dataset && e.target.dataset.i, tip = box.querySelector("#spot");
    if (i === undefined || !tip) return;
    const [p, lg, team] = get();
    tip.textContent = spotText(p, Number(i), lg, team);
    tip.style.left = `${Math.min(78, Math.max(22, (i % GX + .5) / GX * 100))}%`;
    tip.style.top = `${Math.floor(i / GX) / GY * 100}%`;
    tip.hidden = false;
  });
  box.addEventListener("mouseout", (e) => { if (e.target.dataset && e.target.dataset.i !== undefined && box.querySelector("#spot")) box.querySelector("#spot").hidden = true; });
}
