// About screen: how it works, the test results, and the limits.
export function renderAbout(root, { meta }) {
  const season = `${meta.season}-${String(meta.season + 1).slice(2)}`;
  const bar = ([t, v], i) => `<div class="result${i ? "" : " lead"}"><span>${t}</span><div><i style="width:${v}%"></i></div><b>${v}%</b></div>`;
  root.innerHTML = `<div class="about">
  <section>
    <h2>How it works</h2>
    <ol>
      <li>Each player's shots go on a grid of the half court. One cell is 2 feet by 2 feet. The court pictures on this site use 5-foot squares, so a square holds enough shots to read.</li>
      <li>The grid becomes three pictures: where he shoots, what he makes, and his shots off movement (pull-ups, drives, step-backs).</li>
      <li>A small vision network reads the three pictures and writes 16 numbers for the player. This is his shot DNA.</li>
      <li>The network learned one task: take two random halves of a player's season and put them close together, far from other players.</li>
      <li>Shot DNA twins are the network's picks among the ${meta.pool} players with the most similar maps. The atlas is simpler: its two axes come from shot locations only.</li>
    </ol>
  </section>
  <section>
    <h2>The test</h2>
    <p>Seasons 2023-24 and 2024-25 were kept out until the end, and the network never saw the test players. The score is how often half a season of shots finds the right player first.</p>
    <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px">
      ${[["The network", 78], ["Linear method, same size", 73], ["Direct map comparison", 65]].map(bar).join("")}
    </div>
    <table>
      <tr><th>Find the same player from</th><th>Network</th><th>Linear</th><th>Direct map</th></tr>
      <tr><td>the other half of the season</td><td>78%</td><td>73%</td><td>65%</td></tr>
      <tr><td>the next season</td><td>59%</td><td>51%</td><td>56%</td></tr>
      <tr><td>three seasons later</td><td>29%</td><td>24%</td><td>30%</td></tr>
    </table>
    <p class="small" style="margin-top:10px">The network is best inside one season. Across seasons it is about equal to a direct comparison of the maps.</p>
  </section>
  <section>
    <h2>Limits</h2>
    <ul>
      <li>There are no player types in the data. Players form one continuum, so a tag is a rule on shot zones, not a type.</li>
      <li>The network alone made some wrong twins: about 1 in 11 was far away on the shot maps. For that reason it now picks only among the ${meta.pool} players with the most similar maps.</li>
      <li>"Shot DNA" twins and "same spots" twins agree on about 2 of 5 names.</li>
      <li>The defense profile is from the ${meta.defense_season}-${String(meta.defense_season + 1).slice(2)} matchup data: who a player guarded, and how his opponents scored against their usual level. A player who is kept on weak scorers can look better than he is. For centers the scoring numbers follow the coverage scheme, so they are not shown. "3 and D" means a three-point tag and a place in the top fifth for the scoring level of his opponents.</li>
      <li>Shot-type labels come from scorekeepers. They differ a little by arena and by season.</li>
      <li>The cards show the ${season} season, for players who have played in it. A full card needs ${meta.min_attempts} shots. With fewer shots, the map is mixed with the player's last season. A player with no full last season and ${meta.provisional_min} or more shots gets a provisional card, mixed with the average for his position.</li>
      ${meta.history_seasons ? `<li>"All seasons" adds every full player-season from ${meta.history_seasons[0]}-${String(meta.history_seasons[0] + 1).slice(2)} on. A match across many seasons is weaker: three seasons apart, the network found the same player first in only 29% of cases.</li>` : ""}
      <li>This season's shots come in whole feet. All seasons are rounded the same way, so they can be compared.</li>
    </ul>
  </section>
  <section>
    <h2>Data</h2>
    <p>This season's shots and the positions come from ESPN play-by-play and box scores in the <a href="https://github.com/sportsdataverse/sportsdataverse-data">sportsdataverse</a> files. Past seasons and the matchup data come from the public mirror <a href="https://github.com/shufinskiy/nba_data">shufinskiy/nba_data</a> (Apache-2.0). Heat Check is a fan project and is not connected to the NBA or its teams.</p>
  </section></div>`;
}
