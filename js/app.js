// Heat Check. Shell: loads the data files, draws the header, and switches screens by URL hash.
import { renderAtlas } from "./atlas.js?v=1225-1930";
import { renderAbout } from "./about.js?v=1225-1930";
import { renderPlayers } from "./players.js?v=1225-1930";
import { renderCompare } from "./compare.js?v=1225-1930";
import { renderPlay } from "./play.js?v=1225-1930";
import { renderTeams } from "./teams.js?v=1225-1930";
import { renderBuild } from "./build.js?v=1225-1930";

const SCREENS = [["atlas", "Atlas"], ["players", "Players"], ["compare", "Compare"], ["teams", "Teams"], ["build", "Build your card"], ["play", "Play"], ["about", "About"]];
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (id) => document.getElementById(id);
const SITE = "1225-1930";                                                         // the version of the site files, set when the zip is made
let data;

function route() {
  const [path, query] = location.hash.replace(/^#\/?/, "").split("?");
  const name = SCREENS.some(([k]) => k === path) ? path : "atlas";
  return { name, params: new URLSearchParams(query || "") };
}

function draw() {
  const { name, params } = route();
  $("nav").innerHTML = SCREENS.map(([k, t]) => `<a href="#/${k}"${k === name ? ' aria-current="page"' : ""}>${t}</a>`).join("");
  document.title = `${SCREENS.find(([k]) => k === name)[1]} | Heat Check`;
  const fresh = $("screen").cloneNode(false);                               // a new node, so the last screen's listeners do not stay
  $("screen").replaceWith(fresh);
  if (name === "atlas") renderAtlas($("screen"), data, params);
  else if (name === "about") renderAbout($("screen"), data);
  else if (name === "players") renderPlayers($("screen"), data, params);
  else if (name === "compare") renderCompare($("screen"), data, params);
  else if (name === "play") renderPlay($("screen"), data);
  else if (name === "teams") renderTeams($("screen"), data, params);
  else if (name === "build") renderBuild($("screen"), data);
}

async function start() {
  try {
    const [players, meta] = await Promise.all(["players", "meta"].map((f) => fetch(`site_data/${f}.json`, { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(`${f}.json: HTTP ${r.status}`);
      return r.json();
    })));
    // notes written by a language model in the weekly build. The site works without this file.
    const notes = await fetch("site_data/notes.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    data = { players, meta, byId: new Map(players.map((p) => [p.id, p])), notes: (notes && notes.notes) || {} };
  } catch (e) {
    $("screen").innerHTML = `<section class="later"><h2>The data did not load</h2>
      <p>Put <code>players.json</code> and <code>meta.json</code> from <code>build.py</code> in the <code>site_data</code> folder, then reload. (${esc(e.message)})</p></section>`;
    return;
  }
  const { meta, players } = data, season = `${meta.season}-${String(meta.season + 1).slice(2)}`;
  $("season-line").textContent = `NBA SHOT PROFILES / ${season}`;
  $("counts").innerHTML = `<div>PLAYERS <b>${players.length}</b></div><div>BUILT <b>${esc(meta.built)}</b></div>`;
  $("foot").innerHTML = `Shots: ${season} regular season from ESPN play-by-play (<a href="https://github.com/sportsdataverse/sportsdataverse-data">sportsdataverse</a>).
    Past seasons from <a href="https://github.com/shufinskiy/nba_data">shufinskiy/nba_data</a> (Apache-2.0). A fan project, not connected to the NBA or its teams. Site files: ${SITE}.`;
  window.addEventListener("hashchange", draw);
  draw();
}
start();
