// Atlas screen: every player as one dot on two axes. Pick a player to see his profile, shot map and twins.
// With "All seasons" on, past player-seasons can be searched and compared too.
import { esc } from "./app.js?v=1225-1930";
import { NX, NY, mix, fold, short, span, guarded, past, loadPast, offense, defense, change, unpack, courtSvg, effHtml, COURT_NOTE, courtHover, middle, styleHtml, chips, createdHtml, statLine, statNote, badge, marks, noteHtml } from "./shared.js?v=1225-1930";

const W = 800, H = 600, PAD = 34;
let kind = "dna", among = "now", scope = "now", team = "", job = "";

export function renderAtlas(root, { players, meta, byId, notes }, params) {
  const xs = players.map((p) => p.x), ys = players.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const clamp = (v, hi) => Math.max(8, Math.min(hi - 8, v));
  const px = (p) => clamp(PAD + (p.x - x0) / (x1 - x0) * (W - 2 * PAD), W);
  const py = (p) => clamp(H - PAD - (p.y - y0) / (y1 - y0) * (H - 2 * PAD), H);
  const tone = (p) => mix(Math.max(0, Math.min(1, 1 - (p.x - x0) / (x1 - x0))));
  const rank = (v, all) => Math.round(100 * all.filter((u) => u <= v).length / all.length);
  const order = [...players].sort((a, b) => a.x - b.x);
  const top = players.reduce((a, b) => (b.fga > a.fga ? b : a));
  const last = span(meta.season - 1), old = meta.history_seasons;
  const has = (c) => players.some((p) => p.card === c);
  // how much of the difference between players' shot spots each line of the map shows, as a sentence under the map
  const part = (meta.atlas_explained || []).map((v) => Math.round(v * 100));
  const share = part.length ? ` The left-to-right line alone explains ${part[0]}% of the difference between players in where they shoot${part[0] >= 62 && part[0] <= 71 ? " (about two thirds)" : ""}. The up-and-down line adds ${part[1]}%.` : "";
  const changed = players.filter((p) => p.drift && p.drift.notable).sort((a, b) => b.drift.move - a.drift.move);
  // the team and role filter above the map
  const teamNames = [...new Set(players.map((p) => p.team).filter(Boolean))].sort(), jobs = [...new Set(players.map((p) => p.role).filter(Boolean))].sort();
  if (!teamNames.includes(team)) team = "";
  if (!jobs.includes(job)) job = "";
  const pickList = (id, label, all, list, now) => `<select id="${id}" aria-label="${label}"><option value="">${all}</option>${list.map((v) => `<option${v === now ? " selected" : ""}>${esc(v)}</option>`).join("")}</select>`;
  const isPast = (p) => p.season !== undefined;
  const title = (p) => isPast(p) ? `${p.name}, ${span(p.season)}` : p.name;
  const league = (p) => isPast(p) ? past.seasons[p.season] : meta;

  root.innerHTML = `
  <section class="atlas">
    <div class="atlas-main">
      <div class="fig-head label"><span>Fig. 1 / The player map</span><span>One dot = one player. Blue = jump shooters, amber = rim finishers</span></div>
      <div class="find">
        <input id="find" type="search" list="names" placeholder="Find a player" aria-label="Find a player" autocomplete="off">
        <datalist id="names"></datalist>
        ${pickList("fteam", "Show one team on the map", "All teams", teamNames, team)}${jobs.length ? pickList("fjob", "Show one role on the map", "All roles", jobs, job) : ""}
        ${old ? `<div class="switch" id="scope"><button data-scope="now">Current players</button><button data-scope="all">All seasons since ${span(old[0])}</button></div>` : ""}
      </div>
      <div class="key"><span><i></i>${meta.min_attempts}+ shots</span>${has("own") ? `<span><i class="ring"></i>few shots so far, blended with ${last}</span>` : ""}${has("position") ? `<span><i class="open"></i>early card</span>` : ""}<span><i class="past"></i>a past season</span></div>
      <div class="plot-row">
        <div class="y-name"><div>IN-BETWEEN GAME &larr; <span>2ND BIGGEST DIFFERENCE </span>&rarr; RIM AND CORNERS ONLY</div></div>
        <div class="plot" id="plot">
          <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Map of ${players.length} players by shot location. Use the search box to pick a player.">
            <line class="mid" x1="${px({ x: middle(xs) }).toFixed(1)}" y1="0" x2="${px({ x: middle(xs) }).toFixed(1)}" y2="${H}" stroke-width="1.5" stroke-dasharray="6 6"/>
            <line class="mid" x1="0" y1="${py({ y: middle(ys) }).toFixed(1)}" x2="${W}" y2="${py({ y: middle(ys) }).toFixed(1)}" stroke-width="1.5" stroke-dasharray="6 6"/>
            <g id="links"></g>
            <g id="dots">${order.map((p, i) => `<circle class="dot${p.card === "position" ? " prov" : p.card === "own" ? " own" : ""}" data-id="${p.id}" cx="${px(p).toFixed(1)}" cy="${py(p).toFixed(1)}" r="5.5" fill="${tone(p)}" style="--i:${i}"/>`).join("")}</g>
            <g id="tags"></g>
          </svg>
          <div class="tip" id="tip" hidden></div>
        </div>
      </div>
      <div class="x-name"><span>&larr; JUMP SHOOTERS</span><span>THE BIGGEST DIFFERENCE BETWEEN PLAYERS</span><span>RIM FINISHERS &rarr;</span></div>
      <div class="group" id="group" aria-live="polite"></div>
      <p class="small">Players who shoot from the same places sit close together.${share} Dashed lines: the middle player in each direction. Pick a dot or search a name. The lines go to the five players who shoot most like him.</p>
      <div class="profile" id="profile" aria-live="polite"></div>
      <div class="fig2">
        <div class="label" style="margin-bottom:6px">Fig. 2 / Who changed most since last season</div>
        <p class="small" style="margin-bottom:10px">Every player's shots vary a little from game to game. These players changed by at least twice that normal swing, so the change is probably real.</p>
        ${changed.length ? `<ul class="moves">${changed.map((p) => `<li><button data-id="${p.id}">${marks(p)}${esc(p.name)}</button><span>${esc(heading(p))}. The change is ${p.drift.ratio}x his normal game-to-game swing.</span></li>`).join("")}</ul>`
        : `<p>No player has changed by more than twice his normal game-to-game swing.</p>`}
      </div>
    </div>
    <aside class="panel" id="panel" aria-live="polite"></aside>
  </section>`;

  function heading(p) {
    const c = p.career, a = c[c.length - 2], b = c[c.length - 1];
    if (!a) return "New on the map";
    const dx = (b.x - a.x) / (x1 - x0), dy = (b.y - a.y) / (y1 - y0);
    return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "More shots at the rim" : "More jump shots") : (dy > 0 ? "More rim and corner shots" : "More floaters and midrange shots");
  }

  const maps = unpack;
  const court = (p) => courtSvg(p, league(p), meta, title(p)) + COURT_NOTE;
  const efficiency = (p) => effHtml(p, league(p), meta);

  // His five twins, among current players or among past seasons. Each entry gets the card it points to, if it is loaded.
  function twins(p) {
    const raw = isPast(p) ? p[`${among}_${kind}`] : among === "now" ? p[`${kind}_twins`] : p[`past_${kind}_twins`];
    return (raw || []).slice(0, 5).map((t) => ({ ...t, p: t.season === undefined ? byId.get(t.id) : past && past.byKey.get(`${t.id}-${t.season}`) })).filter((t) => t.p || t.season !== undefined);
  }

  function show(p, push) {
    maps(p);
    if (push) history.replaceState(null, "", `#/atlas?p=${p.id}${isPast(p) ? `&s=${p.season}` : ""}`);
    const canTwin = p.card !== "position", list = canTwin ? twins(p) : [];
    const twinIds = new Set(list.filter((t) => t.season === undefined).map((t) => t.id));
    const svg = root.querySelector("svg");
    svg.classList.add("has-sel");
    svg.querySelectorAll(".dot").forEach((d) => {
      const id = Number(d.dataset.id);
      d.classList.toggle("sel", !isPast(p) && id === p.id);
      d.classList.toggle("twin", twinIds.has(id));
    });
    const drawn = list.filter((t) => t.p);
    const mark = (q, big) => `<rect class="mark" x="${px(q) - (big ? 8 : 6)}" y="${py(q) - (big ? 8 : 6)}" width="${big ? 16 : 12}" height="${big ? 16 : 12}" fill="${tone(q)}" transform="rotate(45 ${px(q)} ${py(q)})"/>`;
    root.querySelector("#links").innerHTML = drawn.map((t) => `<line class="link" x1="${px(p)}" y1="${py(p)}" x2="${px(t.p)}" y2="${py(t.p)}"/>`).join("");
    const tag = (q, cls) => `<text class="tag-text ${cls}" x="${Math.min(px(q) + 12, W - 130)}" y="${py(q) + (cls ? -12 : 4)}">${esc(cls ? title(q) : short(q.name) + (isPast(q) ? ` ${String(q.season).slice(2)}-${String(q.season + 1).slice(2)}` : ""))}</text>`;
    const placed = [[px(p), py(p) - 16]];                                   // skip a twin label that would sit on another label
    const free = (q) => placed.every(([a, b]) => Math.abs(a - px(q)) > 70 || Math.abs(b - py(q)) > 15) && placed.push([px(q), py(q)]);
    root.querySelector("#tags").innerHTML = drawn.filter((t) => isPast(t.p)).map((t) => mark(t.p)).join("") + (isPast(p) ? mark(p, true) : "")
      + drawn.filter((t) => free(t.p)).map((t) => tag(t.p, "")).join("") + tag(p, "sel");

    const pct = p.mix ? Math.round(p.mix.own_weight * 100) : 100, when = isPast(p) ? span(p.season) : "this season";
    root.querySelector("#panel").innerHTML = `
      <div class="panel-top label"><span>${isPast(p) ? `Past season ${span(p.season)}` : "Selected player"}</span><span>${badge(p.team)}${esc(p.team || "")}</span></div>
      <h2>${esc(p.name)}</h2>
      <div class="small">${p.fga} shots ${isPast(p) ? `in ${when}` : when}</div>
      <div class="bars">${[["Jump shooters", "Rim finishers", rank(p.x, xs)], ["In-between game", "Rim and corners only", rank(p.y, ys)]].map(([lo, hi, v]) =>
        `<div><div class="bar-ends"><span>${lo}</span><span>${hi}</span></div><div class="track"><b style="left:${v}%"></b></div></div>`).join("")}</div>
      <div><div class="label" style="margin-bottom:6px">Where he shoots, and how well</div>
        ${court(p)}${p.eff && p.eff.efg !== null ? efficiency(p) : ""}</div>
      ${p.card === "own" ? `<div class="note"><b>Few shots this season.</b> The map is ${pct}% this season and ${100 - pct}% his ${last} season.</div>` : ""}
      ${!canTwin ? `<div class="note"><b>Early card.</b> No full ${last} season and ${p.fga} shots. The map is ${pct}% his own shots and ${100 - pct}% the average ${{ G: "guard", F: "forward", C: "center" }[p.mix.position]}. Twins start at ${meta.min_attempts} shots.</div>`
      : `<div><div class="label" style="margin-bottom:8px">Five nearest twins</div>
          <div class="switch"><button data-kind="dna" aria-pressed="${kind === "dna"}">Shot DNA</button><button data-kind="spot" aria-pressed="${kind === "spot"}">Same spots</button>${meta.stat_names ? `<button data-kind="stat" aria-pressed="${kind === "stat"}">Same stats</button>` : ""}</div>
          ${old ? `<div class="switch" style="margin-top:6px"><button data-among="now" aria-pressed="${among === "now"}">Among current players</button><button data-among="past" aria-pressed="${among === "past"}">Among past seasons</button></div>` : ""}
          ${kind === "stat" && p.stats ? `<p class="statline" style="margin-top:8px"><b>${esc(short(p.name))}:</b> ${statLine(p.stats, meta)}</p>` : ""}
          <ol class="twins">${list.map((t) => `<li>${marks(t.p)}<button data-id="${t.id}"${t.season === undefined ? "" : ` data-season="${t.season}"`}>${esc(t.p ? t.p.name : t.name)}${t.season === undefined ? "" : `, ${span(t.season)}`}</button><div class="meter"><i style="width:${Math.round(Math.max(0, t.sim) * 100)}%;background:${t.p ? tone(t.p) : "#1B1F3B"}"></i></div><span>${kind === "stat" ? `${Math.round(t.sim * 100)}%` : t.sim.toFixed(2)}</span>${kind === "stat" ? `<em>${statLine(t.line, meta)}</em>` : ""}</li>`).join("")}</ol>
          <p class="small" style="margin-top:8px">${kind === "stat" ? statNote(meta, !list.length, isPast(p)) : kind === "dna" ? "Shot DNA: the players the model finds most alike. It looks at where he shoots, what he makes, and how many of his shots come on the move." : "Same spots: the players who shoot from the same places."}${kind === "stat" ? "" : " 1.00 = identical."}</p></div>`}`;

    const names = [...(p.three_and_d ? ["3 and D"] : []), ...p.tags];
    root.querySelector("#profile").innerHTML = `
      <div class="label">Profile / ${esc(title(p))}</div>
      <h3>${esc(names[0])}</h3>
      ${chips(p, names.slice(1), meta)}
      ${isPast(p) ? "" : noteHtml(p, notes)}
      <h4 class="off">Offense, ${isPast(p) ? span(p.season) : span(meta.season)}</h4>
      <p>${esc(offense(p, meta.zones, rank(p.x, xs)))}</p>
      ${!isPast(p) && styleHtml(p, meta) ? `<h4 class="how">How he plays, ${span(meta.season)}</h4>${styleHtml(p, meta)}` : ""}
      ${!isPast(p) && p.created ? `<h4 class="how">The shots he set up, ${span(p.created.season)}</h4>${createdHtml(p, players)}` : ""}
      ${p.defense ? `<h4 class="def">Defense, ${last}</h4>${defense(p)}` : ""}
      ${p.zone_change ? `<h4 class="chg">Change in his offense from ${last}</h4>${change(p, meta.zones)}` : ""}`;
    current = p;
  }

  let current = top;
  const names = root.querySelector("#names"), tip = root.querySelector("#tip"), plot = root.querySelector("#plot"), panel = root.querySelector("#panel");
  function fill() {
    root.querySelectorAll("#scope button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.scope === scope)));
    names.innerHTML = players.map((p) => `<option value="${esc(p.name)}">`).join("")
      + (scope === "all" && past ? past.players.map((p) => `<option value="${esc(p.name)} (${span(p.season)})">`).join("") : "");
  }
  const pick = (id) => { const p = byId.get(Number(id)); if (p) show(p, true); };
  async function pickPast(id, season) {
    try { await loadPast(); } catch (e) { panel.insertAdjacentHTML("afterbegin", `<div class="note">The past seasons did not load. (${esc(e.message)})</div>`); return; }
    const p = past.byKey.get(`${id}-${season}`);
    if (!p) return;
    scope = "all";
    fill();
    show(p, true);
  }

  // With a team or a role picked, the other dots fade and the players of the group are listed under the map, most shots first.
  function group() {
    const on = Boolean(team || job), inn = players.filter((p) => (!team || p.team === team) && (!job || p.role === job)).sort((a, b) => b.fga - a.fga), ids = new Set(inn.map((p) => p.id));
    root.querySelector("svg").classList.toggle("filtered", on);
    root.querySelectorAll(".dot").forEach((d) => d.classList.toggle("in", on && ids.has(Number(d.dataset.id))));
    root.querySelector("#group").innerHTML = !on ? "" : `<b>${esc([team, job].filter(Boolean).join(", "))}: ${inn.length} ${inn.length === 1 ? "player" : "players"}.</b>`
      + (inn.length ? inn.map((p) => `<button data-id="${p.id}">${esc(p.name)}</button>`).join("") : " No player on the map is in both groups.");
  }
  root.querySelector(".find").addEventListener("change", (e) => {
    if (e.target.id === "fteam") team = e.target.value;
    else if (e.target.id === "fjob") job = e.target.value;
    else return;
    group();
  });
  root.querySelector("#dots").addEventListener("click", (e) => e.target.dataset.id && pick(e.target.dataset.id));
  root.querySelector("#dots").addEventListener("mouseover", (e) => {
    const p = byId.get(Number(e.target.dataset.id));
    if (!p) return;
    tip.textContent = p.name;
    tip.style.left = `${px(p) / W * 100}%`;
    tip.style.top = `${py(p) / H * 100}%`;
    tip.hidden = false;
  });
  plot.addEventListener("mouseleave", () => { tip.hidden = true; });
  courtHover(panel, () => [current, league(current)]);
  root.querySelector("#find").addEventListener("change", (e) => {
    const q = fold(e.target.value.trim());                                  // "jokic" finds "Jokić"
    if (!q) return;
    const m = q.match(/^(.*) \((\d{4})-\d{2}\)$/);                          // "name (2021-22)" picks a past season
    const now = players.find((p) => fold(p.name) === q) || (!m && players.find((p) => fold(p.name).includes(q)));
    const then = !now && scope === "all" && past && (m ? past.players.find((p) => fold(p.name) === m[1] && p.season === Number(m[2]))
      : [...past.players].reverse().find((p) => fold(p.name).includes(q)));
    if (now) pick(now.id);
    else if (then) show(then, true);
    if (now || then) e.target.value = "";
  });
  root.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.kind) { kind = b.dataset.kind; show(current, false); }
    else if (b.dataset.among) {
      if (b.dataset.among === "past") { try { await loadPast(); } catch (err) { return; } }
      among = b.dataset.among;
      show(current, false);
    } else if (b.dataset.scope) {
      if (b.dataset.scope === "all") { try { await loadPast(); } catch (err) { b.textContent = "Past seasons did not load"; return; } }
      scope = b.dataset.scope;
      fill();
      if (scope === "now" && isPast(current)) { among = "now"; show(top, true); }
    } else if (b.dataset.season) pickPast(b.dataset.id, b.dataset.season);
    else if (b.dataset.id) { pick(b.dataset.id); plot.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
  });

  fill();
  group();
  if (isPast(current) || among === "past" || scope === "all") { among = "now"; scope = "now"; fill(); }        // a new visit starts with current players
  const first = byId.get(Number(params.get("p")));
  if (params.get("s")) { show(top, false); pickPast(params.get("p"), params.get("s")); }
  else show(first || top, false);
}
