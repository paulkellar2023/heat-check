// Build your card: say where your shots come from and how you get them (or answer ten questions, or draw a shot chart)
// and get the NBA players whose game has the same shape. Everything stays in this browser.
// The match uses the five shot zones, the play-style numbers, rebounds, the drawing and two defense answers. It does not use the network:
// spike15 showed that a direct comparison finds a player from a drawing far more often than the network does.
import { esc } from "./app.js?v=1225-1915";
import { GX, GY, NX, coarse, courtSvg, badge, marks } from "./shared.js?v=1225-1915";

const ASK = ["Shots at the rim", "Floaters and short shots", "Midrange jumpers", "Corner threes", "Threes from the top and the wings"];
// the play-style numbers of the data file, as questions and as card text
const HOW = { drives: ["Drives to the rim", "attacks off the drive"], "pull-ups and step-backs": ["Pull-ups and step-backs", "creates his own shot off the dribble"], floaters: ["Floaters", "lives on the floater"],
  "cuts, lobs and putbacks": ["Cuts, lobs and putbacks", "finishes what teammates set up"], "post moves": ["Post-ups: hooks and turnaround shots", "works from the post"],
  "shots off a pass": ["Shots off a pass: catch and shoot", "scores off the pass"], passing: ["Passing: setting up teammates", "sets up teammates"], "free throws": ["Getting to the free-throw line", "gets to the line"], rebounding: ["Rebounding", "crashes the boards"] };
// the role names of the weekly build (ROLE in build_now.py). Rebounding has no role.
const ROLE = { drives: "Driver", "pull-ups and step-backs": "Shot creator", floaters: "Floater specialist", "cuts, lobs and putbacks": "Cutter and lob finisher", "post moves": "Post scorer", "shots off a pass": "Off-the-pass scorer", passing: "Pass-first playmaker", "free throws": "Foul drawer" };
// defense: the position he guards most, and how much his opponents usually score. Offense counts three quarters of the match, defense one quarter.
const GUARD = ["guards", "forwards", "centers"], DEF_PART = .25;
const TAGS = ["Rim-first", "Short-range scorer", "Midrange scorer", "Corner spacer", "Above-the-break shooter"];
const HI = ["lives at the rim", "wins with floaters and short shots", "hunts the midrange jumper", "camps in the corner", "fires from the top of the arc"];
const LO = ["stays out of the paint", "skips the floater", "skips the midrange", "leaves the corners empty", "rarely shoots from the top"];
// ten questions for people who do not play. Each one feeds one shot zone. The link from life to basketball is invented.
const LIFE = [["I take the direct route, even through a crowd.", 0], ["I stick with the old way of doing things, even when there is a newer way.", 2], ["I find my spot and wait for my moment.", 3], ["I take the big swing from far away.", 4],
  ["I decide in the moment, with no plan.", 1], ["I will argue until I get the refund.", 0], ["I plan the group trip and book for everyone.", 4], ["I take the hard job nobody else wants.", 2],
  ["Nobody gets the last slice while I am at the table.", 1], ["I see what people will do before they do it.", 3]];
const TIERS = [[2, "Go-to scorer"], [4, "Starter"], [7, "Rotation player"], [10, "Bench specialist"]];
// zone of each 5-foot square, by its center: the same rule as for the shot zones of the players
const ZSQ = Array.from({ length: GX * GY }, (_, i) => {
  const x = (i % GX + .5) * 5 - 25, y = (Math.floor(i / GX) + .5) * 5 - 5, d = Math.hypot(x, y), three = (Math.abs(x) >= 22 && y <= 8.95) || d >= 23.75;
  return d < 4 ? 0 : d < 14 ? 1 : !three ? 2 : y <= 8.95 ? 3 : 4;
});
const S = { name: "", pic: "", picNote: "", mode: "hoop", rank: 5, streak: 50, moved: false, v: [60, 40, 50, 55, 50], h: [50, 50, 30, 30, 20, 50, 50, 40, 40], gpos: null, gload: 50, life: LIFE.map(() => 50), paint: new Array(GX * GY).fill(0), pack: "sealed", back: false, pop: false };
const zs = (x) => { const m = x.reduce((a, b) => a + b, 0) / x.length, sd = Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / x.length) || 1; return x.map((q) => (q - m) / sd); };
const cosine = (a, b) => a.reduce((s, q, i) => s + q * b[i], 0) / (Math.sqrt(a.reduce((s, q) => s + q * q, 0) * b.reduce((s, q) => s + q * q, 0)) || 1);
const cap = (t) => t[0].toUpperCase() + t.slice(1);
let squares = null;

export function renderBuild(root, { players, meta }) {
  const pool = players.filter((p) => p.card !== "position");
  squares = squares || new Map(pool.map((p) => [p.id, coarse(p.attempts_map)]));                       // plain shares, until spike15 gives the result for a thin drawing
  const kinds = meta.style || [], has = (v) => v !== null && v !== undefined;
  const ways = [...kinds.map((name, i) => ({ name, i, of: (p) => (p.style ? p.style.pct[i] : null) })), { name: "rebounding", i: kinds.length, of: (p) => (p.reb ? p.reb.pct : null) }]
    .filter((w) => HOW[w.name] && pool.some((p) => has(w.of(p))));
  // his place among the defenders by the usual scoring of the players he guarded, 0 to 100
  const loads = pool.filter((p) => p.defense).map((p) => p.defense.load).sort((a, b) => a - b);
  const tough = new Map(pool.filter((p) => p.defense).map((p) => [p.id, 100 * loads.filter((v) => v <= p.defense.load).length / loads.length]));

  const drawn = () => S.paint.some(Boolean);
  // the five zone numbers of the user: from the life questions, from the sliders, or from the drawing
  function mine(fromDrawing) {
    if (S.mode === "life") return [0, 1, 2, 3, 4].map((k) => { const a = LIFE.map(([, z], i) => (z === k ? S.life[i] : null)).filter((q) => q !== null); return a.reduce((x, y) => x + y, 0) / a.length; });
    return fromDrawing ? [0, 1, 2, 3, 4].map((k) => S.paint.reduce((a, v, i) => a + (ZSQ[i] === k ? v : 0), 0)) : S.v;
  }
  // Only the shape counts: the numbers are put on one scale inside each profile, so high ratings for everything change nothing.
  // With sliders and a drawing, each counts half: the two scores are put on one scale across the players first.
  function match() {
    const hoop = S.mode === "hoop", useDraw = hoop && drawn(), useSliders = !useDraw || S.moved;
    const how = hoop ? ways.map((w) => S.h[w.i]) : [], zone = mine(!useSliders), u = [...zone, ...how];
    if (!useDraw && Math.max(...u) === Math.min(...u)) return null;
    const of = (p) => [...p.zones.pct, ...ways.slice(0, how.length).map((w) => w.of(p) ?? 50)], zu = zs(u);
    const a = useSliders ? pool.map((p) => cosine(zu, zs(of(p)))) : null, d = useDraw ? pool.map((p) => cosine(S.paint, squares.get(p.id))) : null;
    const both = a && d, za = both && zs(a), zd = both && zs(d);
    // defense: his share of possessions against the position you guard, and how near his opponents' scoring level is to yours. A player with no defense data gets the middle score.
    const useDef = hoop && S.gpos !== null && tough.size > 0, on = pool.map((p) => tough.has(p.id));
    const part = (f) => { const z = zs(pool.filter((_, i) => on[i]).map(f)); let k = 0; return pool.map((_, i) => (on[i] ? z[k++] : 0)); };
    const pos = useDef && part((p) => p.defense.mix[S.gpos]), lvl = useDef && part((p) => -Math.abs(S.gload - tough.get(p.id)));
    const off = pool.map((_, i) => (both ? za[i] + zd[i] : (a || d)[i])), zo = useDef && zs(off), zg = useDef && zs(pos.map((v, i) => v + lvl[i]));
    // the list is in the order of "key". Its numbers are the same score on the scale of the similarity (1.00 = identical), so the order and the numbers agree
    const raw = pool.map((_, i) => (both ? (a[i] + d[i]) / 2 : (a || d)[i])), key = useDef ? zo.map((v, i) => (1 - DEF_PART) * v + DEF_PART * zg[i]) : off, zk = zs(key);
    const mid = raw.reduce((x, y) => x + y, 0) / raw.length, wide = Math.sqrt(raw.reduce((x, y) => x + (y - mid) ** 2, 0) / raw.length);
    const list = pool.map((p, i) => ({ p, sim: Math.min(1, mid + wide * zk[i]), key: key[i] })).sort((x, y) => y.key - x.key).slice(0, 5);
    const z = zs(zone), best = z.indexOf(Math.max(...z)), worst = z.indexOf(Math.min(...z));
    // your role: the play style you rate highest, if it is clearly above your other play-style ratings (1 standard deviation, the same rule as for the shot tag)
    const jobs = hoop ? ways.filter((w) => ROLE[w.name]) : [], zj = jobs.length ? zs(jobs.map((w) => S.h[w.i])) : [], job = zj.indexOf(Math.max(...zj));
    const second = how.length && useSliders ? HOW[ways[how.indexOf(Math.max(...how))].name][1] : LO[worst];
    return { list, role: jobs.length && zj[job] >= 1 ? ROLE[jobs[job].name] : null, tag: z[best] >= 1 ? TAGS[best] : "Mixed diet", note: `${cap(HI[best])}. ${cap(second)}.`, useDef, by: (both ? "your sliders and your drawing, half each" : useDraw ? "your drawing" : "your sliders") + (useDef ? ", and your defense answers for one quarter" : "") };
  }

  root.innerHTML = `
  <section class="build">
    <div class="build-form">
      <h2 class="title">Put yourself on the map</h2>
      <p>Tell us where your shots come from. We match the mix of your game to NBA shot profiles. Only the mix counts: rating everything 90 gives the same result as rating everything 40. Your photo and answers stay in this browser. Nothing is uploaded.</p>
      <div class="find" style="margin-top:14px">
        <input id="bname" type="text" maxlength="24" placeholder="Name on the card" aria-label="Name on the card" value="${esc(S.name)}">
        <label class="pill photo-pick"><span id="bpiclabel"></span><input id="bpic" type="file" accept="image/*" hidden></label>
        <span id="bpicnote" class="small" aria-live="polite"></span>
      </div>
      <div class="switch" style="margin:14px 0 4px"><button data-mode="hoop">I play basketball</button><button data-mode="life">I do not play. Ask me about life</button></div>
      <div id="bform"></div>
    </div>
    <div class="build-card">
      <div id="bcard"></div>
    </div>
  </section>`;

  function photo() {
    root.querySelector("#bpiclabel").innerHTML = S.pic ? `<img src="${S.pic}" alt=""> Change the photo` : "Add a photo";
    root.querySelector("#bpicnote").textContent = S.picNote || (S.pic ? "Photo added. It shows on the front of the card." : "");
  }

  function form() {
    root.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === S.mode)));
    const row = (label, v, key, i, lo, hi) => `<label class="srow"><span>${label}</span><input type="range" min="1" max="100" value="${v}" data-set="${key}" data-i="${i}"><b>${lo ? "" : v}</b>${lo ? `<small>${lo}</small><small>${hi}</small>` : ""}</label>`;
    const court = `<svg class="court paint" viewBox="0 0 ${NX} ${NX / GX * GY}" role="img" aria-label="Your shot chart. Click the squares.">
          ${S.paint.map((v, i) => `<rect data-sq="${i}" x="${i % GX * 2.5}" y="${Math.floor(i / GX) * 2.5}" width="2.5" height="2.5" fill="#1B1F3B" fill-opacity="${[.03, .3, .55, .8][v]}" stroke="#1B1F3B" stroke-opacity=".12" stroke-width=".04"/>`).join("")}
          <path class="line" d="M1.5 0V6.97A11.875 11.875 0 0 0 23.5 6.97V0M8.5 0V9.5H16.5V0M10.5 1.9H14.5"/><circle class="line" cx="12.5" cy="9.5" r="3"/><circle class="line" cx="12.5" cy="2.5" r=".45" style="fill:#fff;stroke-width:.18"/></svg>`;
    root.querySelector("#bform").innerHTML = S.mode === "hoop" ? `
        <p class="small" style="margin-top:8px">Use the sliders, the drawing, or both. With both, each counts half.</p>
        <div class="label" style="margin:10px 0 6px">Where your shots come from, 1 to 100</div>
        ${ASK.map((q, i) => row(q, S.v[i], "v", i)).join("")}
        ${ways.length ? `<div class="label" style="margin:16px 0 6px">How you play, 1 to 100</div>${ways.map((w) => row(HOW[w.name][0], S.h[w.i], "h", w.i)).join("")}
        <p class="small" style="margin-top:6px">Rate one of these clearly above the others and your card gets a role, for example "Driver". Rebounding gives no role.</p>` : ""}
        <div class="label" style="margin:16px 0 6px">Draw where you shoot</div>
        <p class="small">Click a square to put shots there. Click again for more. A fourth click clears it. The basket is at the top.</p>
        ${court}
        <button class="pill" id="bclear" style="margin-top:10px">Clear the chart</button>
        <div class="label" style="margin:16px 0 6px">Streaky or steady</div>
        ${row("Are you a streaky shooter or a steady one?", S.streak, "streak", 0, "streaky: hot and cold nights", "steady: the same every night")}
        <p class="small" style="margin-top:6px">This goes on your card. It does not change the match.</p>
        ${tough.size ? `<div class="label" style="margin:16px 0 6px">On defense</div>
        <p class="small">Which position do you guard most? Click again to clear.</p>
        <div class="switch" style="margin:6px 0 10px">${GUARD.map((g, k) => `<button data-guard="${k}" aria-pressed="${S.gpos === k}">${cap(g)}</button>`).join("")}</div>
        ${row("Do you take their best scorer or a lower scorer?", S.gload, "gload", 0, "their lowest scorer", "their best scorer")}
        <p class="small" style="margin-top:6px">${S.gpos === null ? "Pick a position to use these two answers." : "These two answers count for one quarter of the match."} NBA defense data is from the ${meta.defense_season}-${String(meta.defense_season + 1).slice(2)} season.</p>` : ""}
        <div class="label" style="margin:16px 0 6px">Reality check</div>
        <p class="small">In a normal pickup game with 10 players on the floor, where do you rank? 1 is the best player, 10 is the last pick. This sets the tier on your card. The sliders set your style only.</p>
        <label class="srow"><span>Your rank</span><input type="range" min="1" max="10" value="${S.rank}" data-set="rank"><b>${S.rank}</b></label>`
      : `
        <div class="label" style="margin:10px 0 6px">Ten questions, no basketball needed</div>
        ${LIFE.map(([q], i) => row(q, S.life[i], "life", i, "not me", "very me")).join("")}
        <p class="small" style="margin-top:8px">For fun only. The link from life to basketball is invented.</p>`;
  }

  // the two faces of the card. "still" = both faces side by side with no links, for the file to download or print
  function faces(m, still) {
    const shown = S.name.trim() || "Your name here", twin = m.list[0].p, tier = S.mode === "hoop" ? TIERS.find(([top]) => S.rank <= top)[1] : "Rookie card";
    const streak = S.mode !== "hoop" ? "" : S.streak <= 35 ? "Streaky" : S.streak >= 65 ? "Steady" : "";
    const who = (t) => marks(t.p) + (still ? `<a>${esc(t.p.name)}</a>` : `<a href="#/players?p=${t.p.id}">${esc(t.p.name)}</a>`);
    const front = `<div class="face front">
        <div class="band"><span>Heat Check</span><span>Rec league edition</span></div>
        ${S.pic ? `<img class="art photo" src="${S.pic}" alt="">` : `<div class="art photo"><span>${esc(shown.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase())}</span></div>`}
        <div class="ribbons"><div class="ribbon">${esc(m.tag)}</div>${m.role ? `<div class="ribbon role">${esc(m.role)}</div>` : ""}</div>
        <div class="strip"><div><b>${esc(tier)}</b>tier</div>${streak ? `<div><b>${streak}</b>shooter</div>` : ""}<div><b>${esc(twin.name)}</b>${badge(twin.team)}closest NBA player</div></div>
        <div class="plate"><div class="pname">${esc(shown)}</div><div class="pteam">${esc(m.note)}</div></div>
      </div>`;
    const back = `<div class="face back">
        <div class="band"><span>${esc(shown)}</span><span>${esc(tier)}</span></div>
        <div class="label">Closest NBA shot profiles</div>
        <ol class="twins">${m.list.map((t) => `<li>${who(t)}<div class="meter"><i style="width:${Math.round(Math.max(0, t.sim) * 100)}%"></i></div><span>${t.sim.toFixed(2)}</span></li>`).join("")}</ol>
        <div class="label" style="margin-top:6px">Your twin's shot map: ${esc(twin.name)}</div>
        ${courtSvg(twin, meta, meta, twin.name, true)}
        <div class="small">Real shots of ${esc(twin.name)} this season. Not a map of your shots. The match uses ${m.by}.</div>
        ${m.useDef ? `<div class="small"><b>On defense:</b> you guard ${GUARD[S.gpos]} and take ${S.gload >= 65 ? "their top scorers" : S.gload <= 35 ? "their lower scorers" : "average scorers"}.${twin.defense ? ` He guarded ${GUARD[S.gpos]} on ${twin.defense.mix[S.gpos]}% of his possessions.` : ""}</div>` : ""}
      </div>`;
    return still ? `<div class="tcard still">${front}</div><div class="tcard still">${back}</div>` : front + back;
  }

  function card() {
    const box = root.querySelector("#bcard"), m = match();
    if (!m) { box.innerHTML = `<div class="note">Move a slider. If all the numbers are equal, there is no mix to match.</div>`; return; }
    if (S.pack !== "open") {
      box.innerHTML = `<div class="pack${S.pack === "opening" ? " rip" : ""}"><div class="pack-top"></div><div class="pack-body"><span>Rec league series</span><b>Heat Check</b><span>1 card inside</span></div></div>
        <button class="pill go" id="brip">Rip open your pack</button>`;
      return;
    }
    box.innerHTML = `
      <div class="tcard${S.pop ? " pop" : ""}${S.back ? " flipped" : ""}" id="btcard">${faces(m, false)}</div>
      <div class="switch" style="justify-content:center"><button id="bflip">Flip the card</button><button id="bseal">Seal the pack again</button></div>
      <div class="switch" style="justify-content:center"><button id="bsave">Download the card</button><button id="bprint">Print or save as PDF</button></div>`;
    S.pop = false;                                                          // the card pops out of the pack once, not on each change
  }

  // One page that holds both faces of the card, with the site's styles and the photo inside it. Used for the download and for printing.
  async function page() {
    const css = await fetch("styles.css").then((r) => r.text()), title = `${S.name.trim() || "My"} Heat Check card`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Bowlby+One&family=Barlow+Condensed:wght@500;700&family=Barlow+Semi+Condensed:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${css}
body { padding: 24px; } .sheet-out { display: flex; flex-wrap: wrap; gap: 36px; justify-content: center; }
.still { width: 380px; } .still .face { transform: none; } .still .tip { display: none; }
@page { size: landscape; margin: 10mm; } @media print { body { background: none; padding: 0; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style></head>
<body><div class="sheet-out build">${faces(match(), true)}</div></body></html>`;
  }

  root.querySelector(".build").addEventListener("input", (e) => {
    const el = e.target;
    if (el.id === "bname") S.name = el.value;
    else if (["rank", "streak", "gload"].includes(el.dataset.set)) S[el.dataset.set] = Number(el.value);
    else if (el.dataset.set) { S[el.dataset.set][Number(el.dataset.i)] = Number(el.value); S.moved = S.moved || el.dataset.set !== "life"; }
    else return;
    if (el.dataset.set && !["life", "streak", "gload"].includes(el.dataset.set)) el.nextElementSibling.textContent = el.value;
    card();
  });
  // The photo is read inside the browser and made smaller. It is kept as text in the page, so it also goes into a downloaded card.
  root.querySelector("#bpic").addEventListener("change", (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const link = URL.createObjectURL(f), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 900 / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      S.pic = c.toDataURL("image/jpeg", .85);
      S.picNote = "";
      URL.revokeObjectURL(link);
      if (root.isConnected) { photo(); card(); }
    };
    img.onerror = () => {
      S.picNote = "This browser cannot show that photo type. Use a JPG or PNG file.";
      URL.revokeObjectURL(link);
      if (root.isConnected) photo();
    };
    img.src = link;
  });
  root.querySelector(".build").addEventListener("click", async (e) => {
    const sq = e.target.closest("[data-sq]"), b = e.target.closest("button");
    if (sq) { const i = Number(sq.dataset.sq); S.paint[i] = (S.paint[i] + 1) % 4; form(); card(); return; }
    if (!b) return;
    if (b.dataset.mode) { S.mode = b.dataset.mode; form(); card(); }
    else if (b.dataset.guard) { S.gpos = S.gpos === Number(b.dataset.guard) ? null : Number(b.dataset.guard); form(); card(); }
    else if (b.id === "bclear") { S.paint.fill(0); form(); card(); }
    else if (b.id === "bflip") { S.back = !S.back; root.querySelector("#btcard").classList.toggle("flipped", S.back); }
    else if (b.id === "bseal") { S.pack = "sealed"; S.back = false; card(); }
    else if (b.id === "brip") {
      S.pop = true;
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) { S.pack = "open"; card(); return; }
      S.pack = "opening";
      card();
      setTimeout(() => { S.pack = "open"; if (root.isConnected) card(); }, 900);
    } else if (b.id === "bsave") {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([await page()], { type: "text/html" }));
      a.download = `heat-check-card-${(S.name.trim() || "me").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.html`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } else if (b.id === "bprint") {
      const old = document.getElementById("bprintframe"), frame = document.createElement("iframe");
      if (old) old.remove();
      frame.id = "bprintframe";
      frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
      frame.srcdoc = await page();
      frame.onload = () => setTimeout(() => { frame.contentWindow.focus(); frame.contentWindow.print(); }, 400);       // a short wait for the fonts
      document.body.appendChild(frame);
    }
  });
  if (S.pack === "opening") S.pack = "open";
  photo();
  form();
  card();
}
