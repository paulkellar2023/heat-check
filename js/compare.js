// Compare screen: two current players side by side, with the three scores of the twin lists.
// Shot DNA is the model's score. Same spots and Same stats use no model.
import { esc } from "./app.js?v=1225-1930";
import { mix, fold, span, unpack, frontHtml, ZONE_NAME } from "./shared.js?v=1225-1930";

export function renderCompare(root, { players, meta, byId }, params) {
  const xs = players.map((p) => p.x), x0 = Math.min(...xs), x1 = Math.max(...xs), tone = (p) => mix(Math.max(0, Math.min(1, 1 - (p.x - x0) / (x1 - x0))));
  const top = [...players].sort((p, q) => q.fga - p.fga);
  const a = byId.get(Number(params.get("a"))) || top[0], b = byId.get(Number(params.get("b"))) || top.find((p) => p !== a);
  const dot = (u, v) => u.reduce((s, x, i) => s + x * v[i], 0), cos = (u, v) => dot(u, v) / Math.sqrt(dot(u, u) * dot(v, v));
  const root2 = (p) => unpack(p).attempts_map.map(Math.sqrt), sc = meta.stat_scale;
  // the same three scores as in the twin lists. null = the score cannot be made for this pair
  const dna = a.dna && b.dna ? dot(a.dna, b.dna) : null, spot = cos(root2(a), root2(b));
  const stat = a.stats && b.stats && sc ? Math.max(0, 1 - Math.hypot(...sc.mean.map((m, i) => (a.stats[i] - b.stats[i]) / sc.sd[i])) / sc.far) : null;
  const row = (name, v, text, why, none) => `<li><b class="lab">${name}</b><div class="meter"><i style="width:${v === null ? 0 : Math.round(Math.max(0, v) * 100)}%"></i></div><span>${v === null ? "none" : text}</span><em>${v === null ? none : why}</em></li>`;
  const pick = (p, side) => `<div class="find"><input type="search" list="cnames" data-side="${side}" placeholder="${esc(p.name)}" aria-label="Player ${side === "a" ? 1 : 2}" autocomplete="off"></div>`;
  const card = (p) => `<div class="tcard${p.role ? " two" : ""}">${frontHtml(unpack(p), meta, meta, span(meta.season), tone(p)).replace('<div class="tip" id="spot" hidden></div>', "")}</div>
      <a href="#/players?p=${p.id}">See his full card</a>`;
  const num = (v, unit) => (v === null || v === undefined ? "" : `${v}${unit}`);
  const line = (name, u, v) => `<tr><td>${name}</td><td>${u}</td><td>${v}</td></tr>`;
  const style = (meta.style || []).map((name, i) => (a.style && b.style ? line(name[0].toUpperCase() + name.slice(1), num(a.style.share[i], ""), num(b.style.share[i], "")) : "")).join("");
  root.innerHTML = `<section class="compare">
    <div class="label">Compare two players / ${span(meta.season)}</div>
    <datalist id="cnames">${players.map((p) => `<option value="${esc(p.name)}">`).join("")}</datalist>
    <div class="compare-row">
      <div class="card-col">${pick(a, "a")}${card(a)}</div>
      <div class="vs">
        <div class="label" style="margin-bottom:8px">How alike are they?</div>
        <ol class="twins">
          ${row("Shot DNA", dna, dna === null ? "" : dna.toFixed(2), "The model's score: where they shoot, what they make and their shots on the move. 1.00 = identical.", `The model needs ${meta.min_attempts} shots, or a full last season, for both players.`)}
          ${row("Same spots", spot, spot.toFixed(2), "Shot places only, with no model. 1.00 = identical.", "")}
          ${row("Same stats", stat, stat === null ? "" : `${Math.round(stat * 100)}%`, "Points, rebounds, assists, threes made and free throws made per game. 100% = identical.", `Both players need ${meta.stat_gate ? meta.stat_gate[0] : 15} games and ${meta.stat_gate ? meta.stat_gate[1] : 15} minutes a game.`)}
        </ol>
        <p class="small" style="margin-top:8px">These are three different questions. Two players can shoot from the same places and still be far apart in points a game. The scores are the same ones as in the twin lists.</p>
      </div>
      <div class="card-col">${pick(b, "b")}${card(b)}</div>
    </div>
    <table class="eff side"><tr><th></th><th>${esc(a.name)}</th><th>${esc(b.name)}</th></tr>
      ${line("Shots this season", a.fga, b.fga)}
      ${meta.zones.map((z, k) => line(`${ZONE_NAME[z]}, % of his shots`, Math.round(a.zones.share[k]), Math.round(b.zones.share[k]))).join("")}
      ${a.stats && b.stats && meta.stat_names ? meta.stat_names.map((n, i) => line(`${n} per game`.replace("FG% per game", "FG%"), num(a.stats[i], ""), num(b.stats[i], ""))).join("") : ""}
      ${style ? `<tr><th colspan="3">How he plays: % of his shots (passing and free throws: for each 100 shots)</th></tr>${style}` : ""}
    </table>
  </section>`;
  root.addEventListener("change", (e) => {
    const side = e.target.dataset.side, q = fold(e.target.value.trim());
    const p = side && q && (players.find((x) => fold(x.name) === q) || players.find((x) => fold(x.name).includes(q)));
    if (p) location.hash = `#/compare?a=${side === "a" ? p.id : a.id}&b=${side === "b" ? p.id : b.id}`;
  });
}
