// Play screen: guess the player from his shot map, and watch where the league shot, season by season.
import { esc } from "./app.js?v=1225-1933";
import { span, courtSvg, courtHover, COURT_NOTE, marks, signed, ZONE_NAME } from "./shared.js?v=1225-1933";

const ROUNDS = 5;
let timer = null;

export function renderPlay(root, { players, meta, byId }) {
  clearInterval(timer);
  timer = null;
  const pool = players.filter((p) => p.card !== "position" && p.fga >= 150 && p.spot_twins.filter((t) => byId.has(t.id)).length >= 3);
  let round = 0, score = 0, answer, options, picked = null, used = new Set();
  // League fact (spike16): where the shots move late in games. The same test for single players failed, so this is a league fact only.
  function lateHtml() {
    const l = meta.late;
    if (!l) return "";
    const k = l.q4.indexOf(Math.max(...l.q4)), zone = ZONE_NAME[meta.zones[k]].toLowerCase();
    return `<div class="late"><div class="label">League fact / late in games</div>
      <p>Late in games the league takes more ${zone}s. In the fourth quarter and overtime they are ${l.q4[k].toFixed(1)} points more of all shots than in the first three quarters. In the last 5 minutes they are ${l.last5[k].toFixed(1)} points more than in the rest of the game.</p>
      <table class="eff"><tr><th>Zone</th><th>4th quarter and overtime</th><th>Last 5 minutes</th></tr>
        ${meta.zones.map((z, i) => `<tr><td>${ZONE_NAME[z]}</td><td>${signed(l.q4[i])}</td><td>${signed(l.last5[i])}</td></tr>`).join("")}</table>
      <p class="small">Each number: that zone's share of all shots late in games, minus its share in the other shots, in points. Seasons ${span(l.seasons[0])} to ${span(l.seasons[1])}. This is true for the league as a whole. A single player has too few late shots in one season to show a habit of his own.</p></div>`;
  }
  root.innerHTML = `<section class="play"><div id="guess"></div><div id="lapse"><p class="small">Loading the seasons...</p></div>${lateHtml()}</section>`;

  function deal() {
    const left = pool.filter((p) => !used.has(p.id));
    answer = left[Math.floor(Math.random() * left.length)];
    used.add(answer.id);
    const wrong = answer.spot_twins.filter((t) => byId.has(t.id)).slice(0, 3).map((t) => byId.get(t.id));
    options = [answer, ...wrong].sort(() => Math.random() - .5);
    picked = null;
    round += 1;
    draw();
  }

  function draw() {
    const done = picked !== null, over = done && round === ROUNDS;
    root.querySelector("#guess").innerHTML = `
      <div class="label">Fig. 1 / Guess the player</div>
      <h2 class="title">Whose shot map is this?</h2>
      <p>Round ${round} of ${ROUNDS}. Score ${score}. The three wrong names are the players who shoot from the most similar spots.</p>
      <div class="guess-row">
        <div class="guess-court">${courtSvg(answer, meta, meta, "", false)}${COURT_NOTE}</div>
        <div class="options">${options.map((p) => `<button class="pill" data-pick="${p.id}"${done ? " disabled" : ""}${done && p.id === answer.id ? ' data-state="right"' : done && p.id === picked ? ' data-state="wrong"' : ""}>${esc(p.name)}</button>`).join("")}
          ${done ? `<p><b>${picked === answer.id ? "Correct." : `No. It is ${esc(answer.name)}.`}</b> ${marks(answer)} <a href="#/players?p=${answer.id}">See his card</a></p>
            <button class="pill go" id="next">${over ? `You got ${score} of ${ROUNDS}. Play again` : "Next map"}</button>` : ""}</div>
      </div>`;
  }

  courtHover(root.querySelector("#guess"), () => [answer, meta]);
  root.querySelector("#guess").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.pick && picked === null) { picked = Number(b.dataset.pick); score += picked === answer.id ? 1 : 0; draw(); }
    else if (b.id === "next") { if (round === ROUNDS) { round = 0; score = 0; used = new Set(); } deal(); }
  });
  if (pool.length >= ROUNDS) deal();
  else root.querySelector("#guess").innerHTML = "<p>Not enough players for the game.</p>";

  fetch("site_data/league.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).then((seasons) => {
    const box = root.querySelector("#lapse");
    if (!box) return;
    let k = seasons.length - 1;
    const frame = (s) => ({ attempts_map: Array.from(atob(s.att), (c) => c.charCodeAt(0) / 255 * s.peak), eff: null });
    const show = () => {
      const s = seasons[k];
      box.querySelector("#lcourt").innerHTML = courtSvg(frame(s), meta, meta, `the league in ${span(s.season)}`, true);
      box.querySelector("#lyear").textContent = span(s.season);
      box.querySelector("#lthree").textContent = `${s.three}%`;
      box.querySelector("#lrange").value = k;
      box.querySelector("#lplay").textContent = timer !== null ? "Stop" : "Play";
    };
    box.innerHTML = `
      <div class="label">Fig. 2 / League time-lapse</div>
      <h2 class="title">Where the whole league shot</h2>
      <div class="guess-row">
        <div class="guess-court" id="lcourt"></div>
        <div class="options">
          <div class="big" id="lyear"></div>
          <div>Threes: <b id="lthree"></b> of all shots</div>
          <input id="lrange" type="range" min="0" max="${seasons.length - 1}" step="1" aria-label="Season">
          <button class="pill go" id="lplay">Play</button>
          <p class="small">Shot locations and the three-point flag, from ${span(seasons[0].season)} on. ${span(meta.season)} is the season so far.</p>
        </div>
      </div>`;
    box.querySelector("#lrange").addEventListener("input", (e) => { k = Number(e.target.value); show(); });
    box.querySelector("#lplay").addEventListener("click", () => {
      if (timer !== null) { clearInterval(timer); timer = null; show(); return; }
      k = 0;
      timer = setInterval(() => { if (!box.isConnected) { clearInterval(timer); timer = null; return; } if (k === seasons.length - 1) { clearInterval(timer); timer = null; } else k += 1; show(); }, 700);
      show();
    });
    show();
  }).catch((e) => { const box = root.querySelector("#lapse"); if (box) box.innerHTML = `<p class="small">The season file did not load (${esc(e.message)}). Run the newest build_now.py.</p>`; });
}
