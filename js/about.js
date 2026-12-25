// About screen: how it works, the test results, what each screen does, the ideas that failed their test, and the limits.
export function renderAbout(root, { meta, notes }) {
  const span = (y) => `${y}-${String(y + 1).slice(2)}`, season = span(meta.season);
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
    <p style="margin-top:10px"><b>What the model does not see.</b> It reads shot maps and nothing else. It gets no points, rebounds, assists, minutes or any other box score number. Each dot on the Atlas is placed by where that player shoots. So two players who are close on the map take their shots from the same places, but they can be far apart in points a game. A star and a bench player can sit side by side.</p>
  </section>
  <section>
    <h2>Where the computer vision is</h2>
    <p>The centre of this project is a model that looks at pictures. It does not read a table of statistics.</p>
    <ul>
      <li><b>The picture.</b> One player in one season is one small image: 25 squares wide and 20 squares high. It has three layers, like the red, green and blue layers of a photo: where he shoots, what he makes, and his shots off movement.</li>
      <li><b>The model.</b> A small convolutional network, the same kind of model that reads photos. It slides a window of 3 by 3 squares over the picture. So it sees shapes, for example a cluster in one corner, an arc of threes or a hot spot at the rim, and not single squares one by one. It has about 23,000 learned numbers and runs on a laptop.</li>
      <li><b>How it learned.</b> Nobody gave it labels such as "shooter" or "big man". It got two random halves of one player's season as two pictures. Its only task was to put those two close together and far from the pictures of other players.</li>
      <li><b>What it gives.</b> 16 numbers for each picture. Two players with similar pictures get similar numbers. This is the Shot DNA.</li>
    </ul>
    <table class="words">
      <tr><th>Uses the vision model</th><th>Does not use it</th></tr>
      <tr><td>Shot DNA twins on the Atlas and Players screens</td><td>The two lines of the Atlas map (shot spots only, with a simple method)</td></tr>
      <tr><td>The check for a real change in how a player shoots since last season</td><td>The "Same spots" and "Same stats" twin lists</td></tr>
      <tr><td>The similar passers under "The shots he set up"</td><td>The play-style numbers, the role names and the Teams screen</td></tr>
      <tr><td></td><td>The match on the Build your card screen</td></tr>
    </table>
    <p class="small" style="margin-top:10px">Why a vision model: squares that are next to each other belong together, and a table of separate numbers loses that. The test below shows what this is worth.</p>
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
    <h2>The rule for every number</h2>
    <p>A number goes on this site only if it is a habit of the player and not luck. The check: his odd games and his even games must give nearly the same number (an agreement of 0.6 or more, where 1 is perfect). Each rule was fixed before the test was run.</p>
  </section>
  <section>
    <h2>How he plays</h2>
    <p>These numbers come from the play-by-play of the ${season} season: the type of each shot, the assist in the play text, and the free throws.</p>
    <ul>
      <li>From the type of shot: drives, pull-ups and step-backs, floaters, post moves, and cuts, lobs and putbacks as one number.</li>
      <li>Shots off a pass: the part of his made shots that came with an assist.</li>
      <li>Passing: his assists for each 100 of his shots. A pass that leads to a missed shot does not count.</li>
      <li>Free throws: his free throws for each 100 shots.</li>
      <li>Shots in transition: the part of his shots that are his team's first shot within 8 seconds after it got the ball by a defensive rebound or a steal. These are fast breaks and quick shots early in a possession. No public file marks them, so this rule is our own. Check: they are 12.5% of all shots, and they go in more often (54% against 45%).</li>
    </ul>
    <p style="margin-top:10px">The role on a card (for example "Driver") is the number where the player stands highest among all players. He gets a role only if he is in the top fifth for that number and has 200 shots or more this season. About 85% of those players have a role, so read it as "what he does most, compared with other players". Test: of the players with a role from odd games, 92% were still in the top third for that number in even games (rule: 85%). 62% had exactly the same role, because many players are high in two numbers. With the ninth number, shots in transition, the same test gave 94%, and 80% for the new role alone (12 of 15 players, rule: 75%).${meta.role_names && meta.style ? meta.style.filter((k) => !meta.role_names[k]).map((k) => ` The number "${k}" is new and gives no role name yet. Its role name must pass the same test first.`).join("") : ""}</p>
    <p class="small" style="margin-top:10px">The first eight passed the rule (0.77 to 0.92). Shots in transition passed at 0.71. Play-by-play has no screens, no dribbles, no touches and no movement without the ball. Those need camera tracking data, which is not public.</p>
  </section>
  ${Object.keys(notes).length ? `<section>
    <h2>Notes written by a language model</h2>
    <p>Some profiles start with a two-sentence note. A language model writes it in the weekly build. It gets only numbers that are on that player's page (his team, shot name, role, most-used zone, play style, eFG% and points, rebounds and assists per game) and it is told to add nothing else. It is not part of the shot model and it does not change any number or twin on this site. A note can still be wrong, so each one is marked.</p>
  </section>` : ""}
  <section>
    <h2>Same stats</h2>
    <p>The Players screen has a third twin list that uses no shot map and no model: the players whose numbers per game are most alike. It is there to compare with the model's list, because the two answer different questions. A Shot DNA twin shoots from the same places. A stats twin scores, rebounds and passes at the same rate.</p>
    <ul>
      <li>Numbers used: points, rebounds, assists, threes made and free throws made, per game. Each passed the rule (0.85 to 0.92 between odd and even games). FG% did not (0.60), so it is shown but not used.</li>
      <li>Test: from a player's odd games, his even games were in the first five for 50% of players (rule: 50%). With points, rebounds and assists only it was 38%.</li>
      <li>The two lists are almost fully different: on average 0.3 of a player's 5 stats twins are also among his 5 Shot DNA twins.</li>
      <li>A star with rare numbers has no close stats twin, so his list shows low percentages.</li>
    </ul>
  </section>
  <section>
    <h2>The shots he set up</h2>
    <p>Some passers have a second map: where their teammates scored off their passes last season. The model reads it as it reads a shot map. An assisted shot is always a make, so the map has shot places only.</p>
    <ul>
      <li>Test inside one season: from a passer's odd games, the model had to find his even games among all passers. With a full season (300 or more assists) it did so in its first five for 70% of passers. A direct comparison of the maps reached 54%.</li>
      <li>Test from one season to the next: 67% for passers who stayed on their team, and 33% for passers who changed teams. The map follows the team more than the passer.</li>
      <li>So the map shows only for a passer with 300 or more assists last season who is still on the same team. Read it as "the shots he set up on that team", not as his own style.</li>
    </ul>
  </section>
  <section>
    <h2>The Teams screen</h2>
    <ul>
      <li>Shot choice and shot making are in points per 100 shots, from field goals only. Free throws are not counted, so a team that draws many fouls looks worse here than it is.</li>
      <li>A zone number gets a color only when the gap to the league is larger than chance gives for that number of shots.</li>
      <li>The champions are the regular-season teams of each title winner since 2020-21. Each one is measured against the league of its own season. Its profile mix counts only players with ${meta.min_attempts} or more shots in that season.</li>
      <li>"Add a player" is a what-if, not a forecast. It takes the player's shots from his own spots. In past seasons, players who changed team moved their shot spots about 20% more than players who stayed, and kept about half of their shot-making edge. The view counts 55% of his edge.</li>
    </ul>
  </section>
  <section>
    <h2>Build your card</h2>
    <ul>
      <li>Your sliders are matched to each player's shot zones, his play-style numbers and his rebounds for each 36 minutes. Only the mix counts, not how high you rate yourself.</li>
      <li>Two defense answers (the position you guard most, and the scoring level of the players you take) are matched to who each player guarded last season. They count for one quarter of the match. A player with no defense data gets the middle score.</li>
      <li>A drawing is compared with each player's shot map in 5-foot squares. With sliders and a drawing, each counts half.</li>
      <li>The network does not read your drawing. In a test, it found the right player in its first five for 30% of players, and a direct comparison did much better.</li>
      <li>Your role is the play style you rate highest, if it is clearly above your other play-style ratings. With equal ratings there is no role.</li>
      <li>Your rank in a pickup game sets the tier on the card. The "streaky or steady" answer is printed on the card and does not change the match.</li>
      <li>Your photo and your answers stay in your browser.</li>
    </ul>
  </section>
  <section>
    <h2>Ideas that did not pass</h2>
    <table class="words">
      <tr><th>Idea</th><th>What the test found</th></tr>
      <tr><td>Forecast of next season's shot mix</td><td>"No change" was the best forecast. A trend line was 53% worse.</td></tr>
      <tr><td>Late-game shot profile of a player</td><td>Agreement of 0.32 at most. One season has too few late shots.</td></tr>
      <tr><td>Matchup score by zone</td><td>Worse than the other team's defense as one number, in 8 of 9 seasons.</td></tr>
      <tr><td>Streaky and steady shooters</td><td>Agreement of 0.00. Hot and cold nights are what chance gives.</td></tr>
      <tr><td>Where a defender changes the other team's shots</td><td>Agreement of 0.35 at most, also with a full season of games. His teammates on the floor decide too much.</td></tr>
      <tr><td>Offensive rebounds as a ninth play-style number</td><td>Steady (0.87), but it ranks players almost the same as cuts, lobs and putbacks (0.87). It adds nothing new.</td></tr>
      <tr><td>Rebound share while he is on the floor</td><td>Steady (0.88 and 0.89), but a copy of numbers the site has: rebounds for each 36 minutes (0.96), and cuts, lobs and putbacks (0.88).</td></tr>
      <tr><td>One blended twin list from Shot DNA and Same stats</td><td>It found a player's other half of games in the first five for 94%. Shot DNA alone: 91%. The rule was 5 points more.</td></tr>
      <tr><td>Who he passes to: threes, or layups and dunks</td><td>Agreement of 0.49 and 0.37. His teammates decide too much.</td></tr>
      <tr><td>Turnovers, and the bad-pass part of them</td><td>Agreement of 0.59 and 0.50. Just below the rule of 0.6.</td></tr>
      <tr><td>This season's map of the shots a passer sets up</td><td>Found in the first five for 37% of passers (rule: 50%). Too few assists so far this season.</td></tr>
    </table>
    <p class="small" style="margin-top:10px">One league fact did hold: late in games, all teams take more threes from above the break.</p>
  </section>
  <section>
    <h2>Limits</h2>
    <ul>
      <li>There are no player types in the data. Players form one continuum, so a tag is a rule on shot zones, not a type.</li>
      <li>The network alone made some wrong twins: about 1 in 11 was far away on the shot maps. For that reason it now picks only among the ${meta.pool} players with the most similar maps.</li>
      <li>"Shot DNA" twins and "same spots" twins agree on about 2 of 5 names.</li>
      <li>The defense profile is from the ${span(meta.defense_season)} matchup data: who a player guarded, and how his opponents scored against their usual level. A player who is kept on weak scorers can look better than he is. For centers the scoring numbers follow the coverage scheme, so they are not shown. "3 and D" means a three-point tag and a place in the top fifth for the scoring level of his opponents.</li>
      <li>Shot-type labels come from scorekeepers. They differ a little by arena and by season. A plain "jump shot" label hides some shots off the dribble.</li>
      <li>The cards show the ${season} season, for players who have played in it. A full card needs ${meta.min_attempts} shots. With fewer shots, the map is mixed with the player's last season. A player with no full last season and ${meta.provisional_min} or more shots gets an early card, mixed with the average for his position.</li>
      <li>The play-style numbers were tested for players with many shots. For a player near ${meta.provisional_min} shots they move more from week to week.</li>
      ${meta.history_seasons ? `<li>"All seasons" adds every full player-season from ${span(meta.history_seasons[0])} on. A match across many seasons is weaker: three seasons apart, the network found the same player first in only 29% of cases.</li>` : ""}
      <li>This season's shots come in whole feet. All seasons are rounded the same way, so they can be compared.</li>
    </ul>
  </section>
  <section>
    <h2>Data</h2>
    <p>This season's shots, play-by-play and positions come from ESPN data in the <a href="https://github.com/sportsdataverse/sportsdataverse-data">sportsdataverse</a> files. Past seasons and the matchup data come from the public mirror <a href="https://github.com/shufinskiy/nba_data">shufinskiy/nba_data</a> (Apache-2.0). Heat Check is a fan project and is not connected to the NBA or its teams.</p>
  </section></div>`;
}
