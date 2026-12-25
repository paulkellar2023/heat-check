"""Heat Check build for the current season (2026-27). Writes the data files for the site.

Past seasons come from the NBA shot files in the mirror, as in build.py.
The current season comes from ESPN play-by-play (sportsdataverse-data files).
Both sources go through one process ("matched" in espn_check.py): each shot is
put on whole feet and spread over its 1-foot square. The network is model.pt
from build.py. It is not trained here.

Cards (rules from spike8 and spike9):
  standard   300+ shots this season
  own        under 300 shots, and 300+ last season: his shots + 100 x his last-season map
  position   no full last season, 100 to 299 shots: his shots + 25 x the average map
             of his position. No twins.
Shot DNA twins are the network's picks among the 50 players closest on the input
maps (twin_audit.py). Tags use zone shares mixed with last season (spike11.py).
The defense profile is from the 2025-26 matchups file (spike10.py and spike12.py).

The past seasons 2020-21 to 2025-26 go into site_data/history.json for the "all seasons" switch.

Run:  python build.py        once, only if model.pt does not exist
      python build_now.py    writes site_data/players.json, meta.json, history.json, league.json, teams.json and champions.json
"""
import base64
import datetime
import io
import json
import pathlib
import re
import tarfile

import numpy as np
import pandas as pd
import requests
import torch
from scipy.ndimage import gaussian_filter
from sklearn.decomposition import PCA
from torch import nn

from build import K, KEY, MIN_FGA, NX, NY, ZONES, counts4, model_input, percentile, pull, shares, tags_of, zone_of, zone_shares

CHAMPS = {2020: "Bucks", 2021: "Warriors", 2022: "Nuggets", 2023: "Celtics", 2024: "Thunder", 2025: "Knicks"}    # NBA champion of each past season (nba.com list)
# play-style numbers from the type of each shot (spike17: odd games against even games 0.86 to 0.93). Three more come from the play text and the free throws.
STYLE = {"drives": "driving", "pull-ups and step-backs": "pull|step back", "floaters": "floating", "cuts, lobs and putbacks": "cutting|alley oop|putback|tip", "post moves": "hook|turnaround"}
# role name (spike19): the play-style number where he stands highest among the cards, if he is in the top fifth and has 200+ shots this season
ROLE = {"drives": "Driver", "pull-ups and step-backs": "Shot creator", "floaters": "Floater specialist", "cuts, lobs and putbacks": "Cutter and lob finisher",
        "post moves": "Post scorer", "shots off a pass": "Off-the-pass scorer", "passing": "Pass-first playmaker", "free throws": "Foul drawer",
        "shots in transition": "Transition scorer"}
ROLE_OFF = {"shots in transition"}                   # role names that are not on the site: the number is new, and the role check in main() has not passed yet
ROLE_MIN, ROLE_CUT = 200, 80
FAST_S = 8                                           # a shot in transition: the team's first shot within this many seconds after a defensive rebound or a steal (spike24)
# "Same stats" twins (spike22): numbers per game from the box scores. These five passed the rule. FG% failed it (0.60) and is shown only.
STAT = {"points": "PTS", "rebounds": "REB", "assists": "AST", "three_point_field_goals_made": "3PM", "free_throws_made": "FTM"}
STAT_GAMES, STAT_MIN, STAT_GAMES_PAST = 15, 15, 40
CREATE_MIN = 300                                     # assists last season for a "shots he set up" map (spike20: the network reads it at this size)
LAPSE_FROM = 2009                                    # first season of the league time-lapse
PAST, NOW = range(2020, 2026), 2026                  # 2026 = the 2026-27 season. ESPN labels it 2027.
PROV_MIN, K_POS, K_OWN, POOL, DEF_POSS = 100, 25, 100, 50, 1500
OFFSET_Y = -0.3                                      # NBA minus ESPN along the court, in feet (espn_check.py)
MOVING = "pull|step back|driving|floating|running|fade ?away|turnaround"
RELEASE = "https://github.com/sportsdataverse/sportsdataverse-data/releases/download/"
COLS = ["SEASON", "PLAYER_ID", "PLAYER_NAME", "GAME_ID", "FX", "FY", "SHOT_MADE_FLAG", "ACTION_TYPE", "THREE", "TEAM_NAME"]
clean = lambda v: (v.str.normalize("NFKD").str.encode("ascii", "ignore").str.decode("ascii").str.lower()
                   .str.replace(r"[^a-z ]", "", regex=True).str.replace(r" (jr|sr|ii|iii|iv)$", "", regex=True).str.strip())
unit = lambda v: v / np.linalg.norm(v, axis=1, keepdims=True)
flat = lambda v: v.reshape(len(v), -1)
parquet = lambda path, cols: pd.read_parquet(io.BytesIO(requests.get(RELEASE + path, timeout=900).content), columns=cols)


def transition(e):
    """True for each shot that is its team's first shot within FAST_S seconds after the team got the ball by a defensive rebound or a steal (spike24).
    e = the play-by-play rows of the regular season. A player's team in a game is the team of his shots and substitutions."""
    num = lambda c: pd.to_numeric(e[c], errors="coerce").to_numpy()
    o = np.lexsort((num("order_index"), num("game_id")))             # by game, then in the order of play
    game, team, home, away, per, t = (num(c)[o] for c in ("game_id", "team_id", "home_team_id", "away_team_id", "period_number", "start_quarter_seconds_remaining"))
    shooter, rid, sid, s_in, s_out = (num(c)[o] for c in ("shooter_player_id", "athlete_id_1", "steal_player_id", "sub_in_player_id", "sub_out_player_id"))
    words = (e.type_text.fillna("") + " " + e.text.fillna("")).str.lower()
    shooting = e.shooting_play.fillna(False).to_numpy(bool)[o]
    has = lambda w: words.str.contains(w).to_numpy()[o]
    fg = shooting & ~e.type_text.fillna("Free Throw").str.startswith("Free Throw").to_numpy()[o] & e.coordinate_x_raw.between(-5, 55).to_numpy()[o] & ~np.isnan(shooter)
    reb = ~shooting & ~np.isnan(rid) & has("rebound") & ~has("team")
    off, steal = reb & has("offensive rebound"), ~shooting & has("steal")
    out, starts = np.zeros(len(o), bool), np.flatnonzero(np.r_[True, game[1:] != game[:-1]])
    for a, b in zip(starts, np.r_[starts[1:], len(o)]):
        side = {}
        for c in (shooter, s_in, s_out):
            for p, tm in zip(c[a:b], team[a:b]):
                if p == p:
                    side.setdefault(p, tm)
        g_team = g_time = g_per = None                                # the last time a team got the ball by a defensive rebound or a steal
        for j in range(a, b):
            if reb[j]:
                tm = side.get(rid[j])
                if not off[j] and tm is not None:
                    g_team, g_time, g_per = tm, t[j], per[j]
            elif steal[j]:
                g_team, g_time, g_per = (side.get(sid[j]) if sid[j] == sid[j] else (away[j] if team[j] == home[j] else home[j])), t[j], per[j]
            if fg[j]:
                out[j] = g_team is not None and g_team == side.get(shooter[j], team[j]) and g_per == per[j] and 0 <= g_time - t[j] <= FAST_S
                g_team = None                                         # only the first shot after the ball is won counts
    res = np.zeros(len(o), bool)
    res[o] = out
    return pd.Series(res, index=e.index)


def espn_shots():
    """Field goal attempts of the current regular season, in the column layout of the NBA files. Also the free throws and the rebounds."""
    e = parquet(f"espn_nba_pbp/play_by_play_{NOW + 1}.parquet", [
        "season_type", "shooting_play", "type_text", "text", "scoring_play", "coordinate_x_raw", "coordinate_y_raw", "shooter_player_name",
        "shooter_player_id", "game_id", "team_id", "home_team_id", "home_team_name", "home_team_mascot", "away_team_name", "away_team_mascot", "points_attempted", "athlete_id_1",
        "away_team_id", "order_index", "period_number", "start_quarter_seconds_remaining", "steal_player_id", "sub_in_player_id", "sub_out_player_id"])
    e = e[e.season_type == 2]
    fast = transition(e)
    words = (e.type_text.fillna("") + " " + e.text.fillna("")).str.lower()                                  # spike19: this finds the rebounds of the box scores
    rb = e[~e.shooting_play.fillna(False).astype(bool) & e.athlete_id_1.notna() & words.str.contains("rebound") & ~words.str.contains("team")]
    reb = pd.DataFrame({"ESPN_ID": pd.to_numeric(rb.athlete_id_1).astype("int64"), "GAME_ID": rb.game_id})
    e = e[e.shooting_play.fillna(False).astype(bool) & e.shooter_player_name.notna()]
    free = e.type_text.fillna("Free Throw").str.startswith("Free Throw")
    ft = pd.DataFrame({"ESPN_ID": e.shooter_player_id[free].astype(int), "PLAYER_NAME": e.shooter_player_name[free], "GAME_ID": e.game_id[free], "made": e.scoring_play[free].fillna(False).astype(int)})
    e = e[~free & e.coordinate_x_raw.between(-5, 55)]
    home = (e.team_id == e.home_team_id).to_numpy()
    three = (e.points_attempted == 3).to_numpy()          # the play text misses about 1 three in 9, so it is not used
    print(f"three-point share of shots: {three.mean():.3f} by points_attempted, {e.text.fillna('').str.contains('three point', case=False).mean():.3f} by the play text")
    return pd.DataFrame({
        "SEASON": NOW, "ESPN_ID": e.shooter_player_id.astype(int), "PLAYER_NAME": e.shooter_player_name, "GAME_ID": e.game_id,
        "FX": e.coordinate_x_raw - 25, "FY": e.coordinate_y_raw + OFFSET_Y, "SHOT_MADE_FLAG": e.scoring_play.fillna(False).astype(int),
        "ACTION_TYPE": e.type_text, "THREE": three, "FAST": fast[e.index].to_numpy(), "AST": e.text.fillna("").str.contains("assist", case=False).to_numpy(),
        "GIVER": clean(e.text.fillna("").str.extract(r"\(([^()]+?) assists?\)", expand=False)),      # the passer's name, as the play text gives it
        "TEAM_NAME": np.where(home, e.home_team_name + " " + e.home_team_mascot, e.away_team_name + " " + e.away_team_mascot)}), ft, reb


def positions(names):
    """G, F or C for each player name, from ESPN box scores. Returns None if the files cannot be read."""
    cols = ["athlete_display_name", "athlete_position_abbreviation"]
    try:
        box = pd.concat(parquet(f"espn_nba_player_boxscores/player_box_{y}.parquet", cols) for y in range(NOW - 1, NOW + 2)).dropna().drop_duplicates()
    except Exception as e:
        print(f"positions not loaded ({type(e).__name__}: {e}). No position cards.")
        return None
    box = box.assign(k=clean(box.iloc[:, 0]), g=box.iloc[:, 1].str[-1])
    return clean(names).map(box[box.g.isin(list("GFC"))].groupby("k").g.agg(lambda v: v.mode()[0]))


def minutes(who, half):
    """Minutes of each player in each game of this season, from ESPN box scores. who = player id by name, half = odd game or not by game id. None if not readable."""
    try:
        b = parquet(f"espn_nba_player_boxscores/player_box_{NOW + 1}.parquet", ["game_id", "season_type", "athlete_display_name", "minutes"])
    except Exception as e:
        print(f"minutes not loaded ({type(e).__name__}: {e}). No rebound number.")
        return None
    b = b[b.season_type == 2]
    b = b.assign(PLAYER_ID=clean(b.athlete_display_name).map(who), m=pd.to_numeric(b.minutes, errors="coerce"), odd=pd.to_numeric(b.game_id, errors="coerce").map(half))
    return b.dropna(subset=["PLAYER_ID", "m", "odd"]).astype({"odd": bool})


def stat_lines(label, keep):
    """Numbers per game for each player of one regular season, from ESPN box scores. Index = his cleaned name. keep = save a copy (a past season does not change)."""
    f = pathlib.Path(f"box_{label - 1}.csv")
    if keep and f.exists():
        return pd.read_csv(f, index_col=0)
    num = ["minutes", *STAT, "field_goals_made", "field_goals_attempted"]
    b = parquet(f"espn_nba_player_boxscores/player_box_{label}.parquet", ["season_type", "athlete_display_name", *num])
    b = b[b.season_type == 2]
    b[num] = b[num].apply(pd.to_numeric, errors="coerce")
    b = b[b.minutes > 0]
    g = b.groupby(clean(b.athlete_display_name).to_numpy())
    n, t = g.size(), g[num].sum()
    out = pd.DataFrame({"g": n, "min": t.minutes / n, **{c: t[c] / n for c in STAT}, "fg": 100 * t.field_goals_made / t.field_goals_attempted.replace(0, np.nan)})
    if keep:
        out.to_csv(f)
    return out


def same_stats(who, name, cards, old):
    """The "Same stats" twin lists. cards = ids with a card now. old = (id, season) of each past card.
    Each number is put on one scale: its distance from the mean of this season's players, in standard deviations.
    Similar: 1 at no distance, 0 at the distance of the two most different players of this season.
    Returns his own line, his 5 twins of this season, his 5 twins of past seasons, and the scale. Empty if the files cannot be read."""
    cols, line, now_t, past_t = list(STAT), {}, {}, {}
    row = lambda t: [round(float(t[c]), 1) for c in cols] + [None if pd.isna(t.fg) else round(float(t.fg), 1)]
    gap = lambda a, b: np.sqrt(((a[:, None] - b[None]) ** 2).sum(-1))
    try:
        t = stat_lines(NOW + 1, False)
        t = t[(t.g >= STAT_GAMES) & (t["min"] >= STAT_MIN)]
        t = t.assign(pid=t.index.map(who)).dropna(subset=["pid"]).astype({"pid": int}).set_index("pid")
        t = t[t.index.isin(cards)]
        mu, sd = t[cols].mean(), t[cols].std()
        z, ids = ((t[cols] - mu) / sd).to_numpy(), t.index.to_numpy()
        d = gap(z, z)
        far = d.max()
        np.fill_diagonal(d, np.inf)
        for i, p in enumerate(ids):
            line[p] = row(t.iloc[i])
            now_t[p] = [{"id": int(ids[j]), "sim": round(float(1 - d[i, j] / far), 3), "line": row(t.iloc[j])} for j in np.argsort(d[i])[:5]]
    except Exception as e:
        print(f"same stats: not built ({type(e).__name__}: {e})")
        return {}, {}, {}, None
    key, rows = clean(name), []
    for y in sorted({y for _, y in old}):
        try:
            b = stat_lines(y + 1, True)
        except Exception as e:
            print(f"same stats: season {y} left out ({type(e).__name__}: {e})")
            continue
        b = b[(b.g >= STAT_GAMES_PAST) & (b["min"] >= STAT_MIN)]
        rows += [(q, y, b.loc[key[q]]) for q, yy in old if yy == y and key.get(q) in b.index]
    if rows:
        zp, who_p = np.array([((r[cols] - mu) / sd).to_numpy(float) for _, _, r in rows]), np.array([q for q, _, _ in rows])
        dp = gap(z, zp)
        dp[ids[:, None] == who_p[None]] = np.inf                      # not his own past seasons
        for i, p in enumerate(ids):
            out = []
            for j in np.argsort(dp[i]):
                if len(out) == 5 or not np.isfinite(dp[i, j]):
                    break
                if who_p[j] not in [x["id"] for x in out]:
                    out.append({"id": int(who_p[j]), "name": name[who_p[j]], "season": int(rows[j][1]), "sim": round(float(max(0, 1 - dp[i, j] / far)), 3), "line": row(rows[j][2])})
            past_t[p] = out
    top = max(line, key=lambda p: line[p][0])
    print(f"same stats: {len(line)} cards with {STAT_GAMES}+ games and {STAT_MIN}+ minutes a game, {len(rows)} past player-seasons with numbers. "
          f"{name[top]} {line[top][:5]}: " + ", ".join(f"{name[x['id']]} {x['sim']:.2f}" for x in now_t[top][:3]) + " | past: " + ", ".join(f"{x['name']} {x['season']} {x['sim']:.2f}" for x in past_t.get(top, [])[:3]))
    return line, now_t, past_t, {"mean": [round(float(v), 3) for v in mu], "sd": [round(float(v), 3) for v in sd], "far": round(float(far), 3)}


def created(embed, who, team, cards):
    """The "shots he set up" map of last season, for passers with CREATE_MIN+ assists who have a card now.
    The map has the places of the shots he assisted. The league's make and movement rates fill the other two channels (spike20).
    spike21: the map follows the team more than the passer, so it is kept only for a passer who is still on the team of that map.
    Twins: the 3 passers of that season whose maps the network finds most alike. Returns {} if the file cannot be read."""
    y, f = NOW - 1, pathlib.Path(f"espn_shots_{NOW - 1}.csv")
    try:
        if not f.exists():
            e = parquet(f"espn_nba_pbp/play_by_play_{NOW}.parquet", ["season_type", "shooting_play", "type_text", "text", "scoring_play", "coordinate_x_raw", "coordinate_y_raw", "shooter_player_name",
                                                                    "team_id", "home_team_id", "home_team_name", "home_team_mascot", "away_team_name", "away_team_mascot"])
            e = e[(e.season_type == 2) & e.shooting_play.fillna(False).astype(bool) & e.shooter_player_name.notna()]
            e = e[~e.type_text.fillna("Free Throw").str.startswith("Free Throw") & e.coordinate_x_raw.between(-5, 55)]
            home = (e.team_id == e.home_team_id).to_numpy()
            pd.DataFrame({"FX": e.coordinate_x_raw - 25, "FY": e.coordinate_y_raw + OFFSET_Y,
                          "CAT": 2 * e.scoring_play.fillna(False).astype(int) + e.type_text.fillna("").str.contains(MOVING, case=False).astype(int),
                          "GIVER": clean(e.text.fillna("").str.extract(r"\(([^()]+?) assists?\)", expand=False)),
                          "TEAM_NAME": np.where(home, e.home_team_name + " " + e.home_team_mascot, e.away_team_name + " " + e.away_team_mascot)}).to_csv(f, index=False)
        d = pd.read_csv(f).assign(SEASON=y, PLAYER_ID=0)
    except Exception as e:
        print(f"shots he set up: last season not loaded ({type(e).__name__}: {e}). No map.")
        return {}
    a = d.assign(PLAYER_ID=d.GIVER.map(who)).dropna(subset=["PLAYER_ID"]).astype({"PLAYER_ID": int})          # one row for each assisted shot, under the passer
    n = a.groupby("PLAYER_ID").size()
    pool = [q for q in n[n >= CREATE_MIN].index if q in cards]
    if len(pool) < 4:
        print(f"shots he set up: only {len(pool)} passers with {CREATE_MIN}+ assists. No map.")
        return {}
    then = a.groupby("PLAYER_ID").TEAM_NAME.agg(lambda v: v.mode().iloc[0])
    lg = matched(d, pd.MultiIndex.from_tuples([(y, 0)], names=KEY))[0]
    tot = lg.sum(0).clip(1e-9)
    rate, move = (lg[2] + lg[3]) / tot, (lg[1] + lg[3]) / tot
    q = matched(a[a.PLAYER_ID.isin(pool)], pd.MultiIndex.from_product([[y], pool], names=KEY)).sum(1)
    c = np.stack([q * (1 - rate) * (1 - move), q * (1 - rate) * move, q * rate * (1 - move), q * rate * move], 1)
    e = embed(model_input(c, np.ones(len(pool))))
    if not np.isfinite(e).all():
        print(f"shots he set up: CHECK, {int((~np.isfinite(e)).any(1).sum())} of {len(pool)} passers have a map the network could not read")
    sim, sh = e @ e.T, shares(c)[:, 0]
    np.fill_diagonal(sim, -np.inf)
    out = {p: {"season": y, "team": then[p], "n": int(n[p]), "map": np.round(sh[i] * 10000).astype(int).ravel().tolist(),
               "twins": [{"id": int(pool[j]), "sim": round(float(sim[i, j]), 3)} for j in np.argsort(-sim[i])[:3]]}
           for i, p in enumerate(pool) if then[p] == team.get(p)}
    print(f"shots he set up, {y}-{str(y + 1)[2:]}: {len(pool)} passers with {CREATE_MIN}+ assists and a card, {len(out)} still on that team")
    return out


def defense(year, pos, tag, name):
    """Defense profile for each defender with DEF_POSS+ possessions, from the mirror's matchups file
    (spike10 and spike12). person_id is the scorer and matchups_person_id is the defender.
    Who he guarded: load (the usual scoring of his opponents), their positions, their shot tags, and
    the three players he guarded most. How well, for guards and forwards only: "stop" = points per 100
    possessions that his opponents scored under their usual level, and "deny3" = the same for
    three-point attempts. For centers these two numbers follow the coverage scheme, so they are left out."""
    f = pathlib.Path(f"matchups_{year}.csv")
    if not f.exists():
        index = requests.get("https://raw.githubusercontent.com/shufinskiy/nba_data/main/list_data.txt", timeout=60).text
        url = re.search(rf"^matchups_{year}\W+(https?://\S+)", index, re.M).group(1)
        with tarfile.open(fileobj=io.BytesIO(requests.get(url, timeout=600).content), mode="r:xz") as tar:
            pd.read_csv(tar.extractfile(tar.getmembers()[0])).to_csv(f, index=False)
    num = ["partial_possessions", "player_points", "matchup_three_pointers_attempted"]
    m = pd.read_csv(f, usecols=["person_id", "matchups_person_id", *num]).rename(columns={"person_id": "OFF", "matchups_person_id": "DEF"})
    o = m.groupby("OFF")[num].sum()
    usual = lambda c: m.OFF.map(o[c] / o.partial_possessions.clip(lower=1)) * m.partial_possessions
    m = m.assign(x_pts=usual("player_points"), x_tpa=usual("matchup_three_pointers_attempted"),
                 opos=m.OFF.map(pos).fillna("?"), otag=m.OFF.map(tag).fillna("Low-volume shooter"))
    g = m.groupby("DEF")[[*num, "x_pts", "x_tpa"]].sum()
    g = g[g.partial_possessions >= DEF_POSS]
    d = pd.DataFrame({"poss": g.partial_possessions, "load": 100 * g.x_pts / g.partial_possessions, "pos": pos.reindex(g.index),
                      "stop": 100 * (g.x_pts - g.player_points) / g.partial_possessions,
                      "deny3": 100 * (g.x_tpa - g.matchup_three_pointers_attempted) / g.partial_possessions})
    d["load_pct"] = percentile(d.load.to_numpy())
    inside = d.groupby("pos")[["stop", "deny3"]].rank(pct=True).mul(100).reindex(d.index)
    m = m[m.DEF.isin(d.index)]
    mix, types, most = (m.groupby(["DEF", c]).partial_possessions.sum() for c in ("opos", "otag", "OFF"))
    out = {}
    for i, r in d.iterrows():
        gf = r.pos in ("G", "F")
        well = lambda c: {"v": round(float(r[c]), 1), "pct": int(min(inside.loc[i, c], 99))} if gf else None
        out[int(i)] = {"season": year, "pos": r.pos if isinstance(r.pos, str) else None, "load": round(float(r.load), 1), "load_pct": int(r.load_pct) if gf else None,
                       "mix": [int(round(100 * mix[i].get(k, 0) / r.poss)) for k in "GFC"],
                       "types": [[k, int(round(100 * v / r.poss))] for k, v in types[i].nlargest(3).items()],
                       "most": [name.get(k, "unknown") for k in most[i].nlargest(3).index], "stop": well("stop"), "deny3": well("deny3")}
    return out, d.load


def matched(d, keys):
    """Shot counts after the one process for both sources: whole feet, spread over the 1-foot square."""
    fx, fy = d.FX.to_numpy(), d.FY.to_numpy()
    return np.mean([counts4(d.assign(LOC_X=(fx + a) * 10, LOC_Y=(fy + b) * 10), keys) for a in (-.25, .25) for b in (-.25, .25)], 0)


def nearest(sim, pool=None, block=None):
    """Order of the columns for each row, best first. With pool, only the POOL best columns of pool can be picked."""
    sim = np.where(block, -np.inf, sim) if block is not None else sim.copy()
    if pool is not None:
        pool = np.where(block, -np.inf, pool) if block is not None else pool
        sim[pool < -np.sort(-pool, 1)[:, [POOL - 1]]] = -np.inf
    return np.argsort(-sim, 1), sim


def main():
    if not pathlib.Path("model.pt").exists():
        raise SystemExit("model.pt not found. Run build.py once first.")
    enc = nn.Sequential(nn.Conv2d(3, 16, 3, 2, 1), nn.ReLU(), nn.Conv2d(16, 32, 3, 2, 1), nn.ReLU(), nn.Flatten(), nn.Linear(32 * 5 * 7, K))
    enc.load_state_dict(torch.load("model.pt", map_location="cpu"))
    enc.eval()
    embed = lambda x: unit(enc(torch.tensor(x, dtype=torch.float32)).detach().numpy())

    # past seasons (NBA files) and the current season (ESPN), in one table
    old = pd.concat([pull(y).assign(SEASON=y) for y in PAST], ignore_index=True)
    if "SHOT_MADE_FLAG" not in old and "EVENT_TYPE" in old:
        old["SHOT_MADE_FLAG"] = (old.EVENT_TYPE == "Made Shot").astype(int)
    # League fact for the Play screen (spike16): where the shots move late in games. Late minus the other shots, in points of share, for each zone.
    late = None
    if {"PERIOD", "MINUTES_REMAINING"} <= set(old.columns):
        zl, q4 = zone_of(old.LOC_X.to_numpy(), old.LOC_Y.to_numpy()), (old.PERIOD >= 4).to_numpy()
        last5, real = q4 & (old.MINUTES_REMAINING < 5).to_numpy(), zl >= 0            # a heave from beyond 40 feet has no zone (-1) and is left out
        part = lambda m: np.bincount(zl[m & real], minlength=5) / (m & real).sum()
        gap = lambda m: [round(float(v), 1) for v in 100 * (part(m) - part(~m))]
        late = {"seasons": [PAST[0], PAST[-1]], "q4": gap(q4), "last5": gap(last5)}
        print("late in games, share of shots against the other shots, by zone: 4th quarter and overtime " + ", ".join(f"{z} {v:+.1f}" for z, v in zip(ZONES, late["q4"]))
              + " | last 5 minutes " + ", ".join(f"{z} {v:+.1f}" for z, v in zip(ZONES, late["last5"])))
    old = old.assign(FX=np.round(old.LOC_X / 10), FY=np.round(old.LOC_Y / 10 - OFFSET_Y) + OFFSET_Y,
                     THREE=zone_of(old.LOC_X.to_numpy(), old.LOC_Y.to_numpy()) >= 3)
    now, ft, reb = espn_shots()
    known = old.drop_duplicates("PLAYER_ID", keep="last")
    ids = pd.Series(known.PLAYER_ID.to_numpy(), index=clean(known.PLAYER_NAME)).groupby(level=0).last()
    for t in (now, ft):
        t["PLAYER_ID"] = clean(t.PLAYER_NAME).map(ids).fillna(-t.ESPN_ID).astype(int)            # no NBA id: minus the ESPN id
    reb["PLAYER_ID"] = reb.ESPN_ID.map(now.drop_duplicates("ESPN_ID").set_index("ESPN_ID").PLAYER_ID)
    df = pd.concat([old[COLS], now[COLS]], ignore_index=True)
    df["LOC_X"], df["LOC_Y"] = df.FX * 10, df.FY * 10
    df["CAT"] = 2 * df.SHOT_MADE_FLAG.astype(int) + df.ACTION_TYPE.fillna("").str.contains(MOVING, case=False).astype(int)
    z = zone_of(df.LOC_X.to_numpy(), df.LOC_Y.to_numpy())
    three = df.THREE.to_numpy(bool)
    df["ZONE"] = np.where(three & (z >= 0) & (z < 3), np.where(df.LOC_Y <= 89.5, 3, 4), np.where(~three & (z >= 3), 2, z))
    shots_now = df[df.SEASON == NOW].sort_values("GAME_ID", kind="stable")
    name = pd.concat([now, old]).drop_duplicates("PLAYER_ID", keep="last").set_index("PLAYER_ID").PLAYER_NAME      # NBA spelling if he has one
    team = shots_now.groupby("PLAYER_ID").TEAM_NAME.last()
    n = df.groupby(KEY).size()
    n_now = n.xs(NOW, level="SEASON")
    new = n_now[(n_now.index < 0) & (n_now >= PROV_MIN)]
    print(f"current season: {len(shots_now)} shots, {len(n_now)} players, {(n_now.index > 0).mean():.0%} matched to an NBA id")
    print(f"no NBA id and {PROV_MIN}+ shots (rookies are correct here): " + ", ".join(name[new.index]))
    print("team names:", ", ".join(sorted(team.unique())[:6]))

    # rows: every full player-season, plus the mixed cards of the current season
    full = n[n >= MIN_FGA].index
    had = set(p for y, p in full if y == NOW - 1)
    pos = positions(name)
    own = [p for p, v in n_now.items() if v < MIN_FGA and p in had]
    by_pos = [p for p, v in n_now.items() if PROV_MIN <= v < MIN_FGA and p not in had and pos is not None and pd.notna(pos.get(p))]
    keys = full.append(pd.MultiIndex.from_product([[NOW], own + by_pos], names=KEY))
    season, pid = keys.get_level_values("SEASON").to_numpy(), keys.get_level_values("PLAYER_ID").to_numpy()
    kind = np.array(["standard"] * len(full) + ["own"] * len(own) + ["position"] * len(by_pos))
    where = {(y, p): i for i, (y, p) in enumerate(zip(season, pid))}
    fga = n[keys].to_numpy()
    c = matched(df[pd.MultiIndex.from_frame(df[KEY]).isin(keys)], keys)
    std = kind == "standard"
    share = (pd.Series((c[std, 1] + c[std, 3]).sum((1, 2))).groupby(season[std]).sum() / pd.Series(c[std].sum((1, 2, 3))).groupby(season[std]).sum())
    s = (share[list(PAST)].mean() / share).loc[season].to_numpy()

    # mixed cards: his shots plus a prior map
    P = c / c.sum((1, 2, 3), keepdims=True)
    last = std & (season == NOW - 1)
    prior = {g: P[last & (pos.reindex(pid) == g).to_numpy()].mean(0) for g in "GFC"} if pos is not None else {}
    cm = c.copy()
    for i in np.flatnonzero(kind == "own"):
        cm[i] += K_OWN * P[where[(NOW - 1, pid[i])]]
    for i in np.flatnonzero(kind == "position"):
        cm[i] += K_POS * prior[pos[pid[i]]]
    x = model_input(cm, s)
    spots = shares(cm)[:, 0].reshape(len(keys), -1) * NX * NY
    e, u, a = embed(x), unit(flat(x)), unit(np.sqrt(spots))
    cur, cur_std = np.flatnonzero(season == NOW), np.flatnonzero((season == NOW) & std)
    T, O = np.flatnonzero((season == NOW) & (kind != "position")), np.flatnonzero(season != NOW)
    print(f"cards: {len(cur_std)} standard, {len(own)} own mix, {len(by_pos)} position mix. {len(n_now) - len(cur)} current players have no card")

    # atlas: two axes from the attempts maps of the standard and own-mix cards
    p2 = PCA(2).fit(spots[T])
    comp = p2.components_.reshape(2, NY, NX)
    flip = np.sign([comp[0, 2, 12], comp[1, 3, 0] + comp[1, 3, NX - 1]])
    xy = p2.transform(spots) * flip
    for k in range(2):
        o = T[np.argsort(xy[T, k])]
        print(f"axis {k + 1} ({p2.explained_variance_ratio_[k]:.2f}) low: " + ", ".join(name[pid[o[:6]]]) + " | high: " + ", ".join(name[pid[o[-6:]]]))

    # twins among the current cards, and among past seasons. Shot DNA twins come from the input pool.
    me, other = np.eye(len(T), dtype=bool), pid[T][:, None] == pid[O][None, :]
    order = {"dna": nearest(e[T] @ e[T].T, u[T] @ u[T].T, me), "spot": nearest(a[T] @ a[T].T, None, me),
             "past_dna": nearest(e[T] @ e[O].T, u[T] @ u[O].T, other), "past_spot": nearest(a[T] @ a[O].T, None, other)}
    free = nearest(e[T] @ e[T].T, None, me)[0][:, :5]
    kept = np.mean([len(np.intersect1d(p, q)) / 5 for p, q in zip(free, order["dna"][0][:, :5])])
    print(f"shot DNA twins: {1 - kept:.1%} of the first 5 changed because of the pool of {POOL}")
    slot = {r: k for k, r in enumerate(T)}

    def twins(i, kind_):
        o, sim = order[kind_]
        return [{"id": int(pid[T[j]]), "sim": round(float(sim[slot[i], j]), 3)} for j in o[slot[i], :10]]

    def past_twins(i, kind_):
        o, sim = order[kind_]
        out = []
        for j in o[slot[i]]:
            if len(out) == 5 or not np.isfinite(sim[slot[i], j]):
                break
            if pid[O[j]] not in [t["id"] for t in out]:
                out.append({"id": int(pid[O[j]]), "name": name[pid[O[j]]], "season": int(season[O[j]]), "sim": round(float(sim[slot[i], j]), 3)})
        return out

    # scores for the standard cards. uniqueness now uses the input maps (twin_audit.py), not the network.
    d_std = shots_now[shots_now.PLAYER_ID.isin(pid[cur_std])]
    odd = (d_std.groupby("PLAYER_ID").GAME_ID.rank(method="dense") % 2 == 1).to_numpy()
    k_std = keys[cur_std]
    e_odd, e_even = (embed(model_input(matched(h, k_std), s[cur_std])) for h in (d_std[odd], d_std[~odd]))
    floor = np.linalg.norm(e_odd - e_even, axis=1) / np.sqrt(2)
    sim_in = u[cur_std] @ u[T].T
    sim_in[pid[cur_std][:, None] == pid[T][None, :]] = -1
    near5 = 1 - np.sort(sim_in, 1)[:, -5:].mean(1)
    logn = np.log(fga[cur_std])
    resid = lambda v: v - np.polyval(np.polyfit(logn, v, 1), logn)
    unique, focus = percentile(resid(near5)), percentile(-resid(floor))
    prev = np.array([where.get((NOW - 1, p), -1) for p in pid[cur_std]])
    move = np.where(prev >= 0, np.linalg.norm(e[cur_std] - e[prev], axis=1), np.nan)
    median_move = float(np.nanmedian(move))
    score = {r: k for k, r in enumerate(cur_std)}

    # zones and tags. Tags use zone shares mixed with last season, for every player with a full last season
    # (spike11: 80% match with the full-season tag after 30 games). An own-mix card also shows the mixed shares.
    zs = zone_shares(shots_now, pid[cur]).copy()
    zr, zt = zs.copy(), zs.copy()                                      # zr = this season only, for the change against last season
    lastz = dict(zip(pid[last], zone_shares(df[df.SEASON == NOW - 1], pid[last])))
    for k, r in enumerate(cur):
        if pid[r] in lastz:
            zt[k] = (fga[r] * zs[k] + K_OWN * lastz[pid[r]]) / (fga[r] + K_OWN)
            if kind[r] == "own":
                zs[k] = zt[k]
    z_sorted = np.sort(zt[kind[cur] != "position"], axis=0)            # percentiles are against the standard and own-mix cards
    zp = np.array([np.searchsorted(z_sorted[:, k], zt[:, k], side="right") for k in range(5)]).T * 100 // len(z_sorted)
    print("first tag:", pd.Series([tags_of(q)[0] for q in zp]).value_counts().to_dict())

    # efficiency, from this season's shots only. Expected eFG = the league's eFG in each zone, weighted by where he shoots.
    worth = np.array([1, 1, 1, 1.5, 1.5])
    g = shots_now[shots_now.ZONE >= 0].groupby(["PLAYER_ID", "ZONE"]).SHOT_MADE_FLAG.agg(["size", "sum"]).unstack(fill_value=0)
    z_att, z_made = (g[k].reindex(index=pid[cur], columns=range(5), fill_value=0).to_numpy() for k in ("size", "sum"))
    lg_att, lg_made = g["size"].sum().reindex(range(5)).to_numpy(), g["sum"].sum().reindex(range(5)).to_numpy()
    lg_efg = lg_made / lg_att * worth
    fts = ft.groupby("PLAYER_ID").made.agg(["sum", "size"])
    ftm, fta = (fts[k].reindex(pid[cur]).fillna(0).to_numpy() for k in ("sum", "size"))
    pts = (z_made * np.where(worth > 1, 3, 2)).sum(1) + ftm
    efg, xefg = (z_made * worth).sum(1) / z_att.sum(1), (z_att * lg_efg).sum(1) / z_att.sum(1)
    ts = pts / (2 * (z_att.sum(1) + .44 * fta))
    lg_ts = ((lg_made * np.where(worth > 1, 3, 2)).sum() + ft.made.sum()) / (2 * (lg_att.sum() + .44 * len(ft)))
    lg_map = shares(cm[T].sum(0, keepdims=True))[0]
    pc = lambda v: None if not np.isfinite(v) else round(float(v) * 100, 1)
    print(f"league this season: eFG {(lg_made * worth).sum() / lg_att.sum():.3f}, TS {lg_ts:.3f}. eFG by zone: " + ", ".join(f"{a} {b:.3f}" for a, b in zip(ZONES, lg_efg)))

    # How he plays, this season (spike17). From the type of each shot: the STYLE shares. From the play text: the part of his makes that
    # came off a pass, and his assists for each 100 of his shots. From the free throws: free throws for each 100 shots.
    # Each number also as a place among the cards, 0 to 100. Play-by-play has no screens and no movement without the ball.
    same = clean(name.reindex(n_now.index))
    who = pd.Series(same.index, index=same.to_numpy())
    who = who[~who.index.duplicated(keep=False)]                      # a name that two players share cannot be matched

    def style_of(d, f):
        kind_, hit, by = d.ACTION_TYPE.fillna("").str.lower(), d.SHOT_MADE_FLAG == 1, d.PLAYER_ID
        out = pd.DataFrame({k: 100 * (kind_.str.contains(v) & ~(kind_.str.contains("driving") if k == "post moves" else False)).groupby(by).mean() for k, v in STYLE.items()})
        shots_ = d.groupby(by).size()
        out["shots off a pass"] = 100 * d.AST[hit].groupby(by[hit]).mean()
        out["passing"] = 100 * d.GIVER.dropna().map(who).dropna().value_counts().reindex(shots_.index).fillna(0) / shots_
        out["free throws"] = 100 * f.groupby("PLAYER_ID").size().reindex(shots_.index).fillna(0) / shots_
        out["shots in transition"] = 100 * d.FAST.groupby(by).mean()
        return out
    st = style_of(now, ft).reindex(pid[cur])
    if not now.AST.any():
        st[["shots off a pass", "passing"]] = np.nan
        print("NO ASSIST TEXT FOUND: the two pass numbers are left out")
    st_pct = st.rank(pct=True).mul(100).round()
    on = [k for k in ROLE if k in st and k not in ROLE_OFF]           # the numbers that give a role name
    high = st_pct[on].fillna(-1)
    role = np.where((high.max(axis=1).to_numpy() >= ROLE_CUT) & (fga[cur] >= ROLE_MIN), high.idxmax(axis=1).map(ROLE).to_numpy(), None)
    half = dict(zip(np.sort(now.GAME_ID.unique()), np.arange(now.GAME_ID.nunique()) % 2 == 1))
    odd_s, odd_f = now.GAME_ID.map(half).to_numpy(bool), ft.GAME_ID.map(half).fillna(False).to_numpy(bool)
    s_odd, s_even = (style_of(now[m], ft[q]).reindex(pid[cur]) for m, q in ((odd_s, odd_f), (~odd_s, ~odd_f)))
    print("how he plays, mean of the cards and odd against even games (standard cards): "
          + ", ".join(f"{k} {st[k].mean():.0f} ({s_odd.loc[pid[cur_std], k].corr(s_even.loc[pid[cur_std], k]):.2f})" for k in st.columns)
          + f". Passers matched by name: {now.GIVER.map(who).notna().sum() / max(1, now.GIVER.notna().sum()):.0%} of assists")
    print(f"roles: {sum(v is not None for v in role)} of the {int((fga[cur] >= ROLE_MIN).sum())} cards with {ROLE_MIN}+ shots. " + ", ".join(f"{k} {v}" for k, v in pd.Series(role).value_counts().items()))

    # Role check with every number of ROLE, on odd and even games (rule 3 of spike19). Rule, fixed on 2026-12-25: a role name leaves ROLE_OFF only if
    # 85% or more of all players with a role from odd games are still in the top third for that number in even games,
    # and 75% or more of the players with the new role (8 players or more).
    if ROLE_OFF:
        every, big = [k for k in ROLE if k in st], fga[cur] >= ROLE_MIN
        p_odd, p_even = (v[every].rank(pct=True).mul(100).fillna(-1) for v in (s_odd, s_even))
        best, got = p_odd.idxmax(axis=1), (p_odd.max(axis=1) >= ROLE_CUT).to_numpy() & big
        stay = pd.Series([p_even.loc[i, best[i]] >= 67 for i in p_odd.index[got]], index=best[got].to_numpy(), dtype=bool)
        all9 = st_pct[every].fillna(-1)
        print(f"role check with {len(every)} numbers, odd against even games: {len(stay)} players with a role from odd games, {stay.mean():.0%} still in the top third in even games (rule: 85%)")
        for k in sorted(ROLE_OFF & set(every)):
            mine, would = stay[stay.index == k], ((all9.idxmax(axis=1) == k) & (all9.max(axis=1) >= ROLE_CUT)).to_numpy() & big
            ok = stay.mean() >= .85 and len(mine) >= 8 and mine.mean() >= .75
            print(f"  '{ROLE[k]}': {len(mine)} players from odd games, {mine.mean() if len(mine) else 0:.0%} still in the top third (rule: 75% and 8 players or more) -> "
                  f"{'PASS: the role name can go on the site' if ok else 'FAIL: the role name stays off'}. With all games {int(would.sum())} players would get it: "
                  + ", ".join(f"{name[i]} {st.loc[i, k]:.0f}%" for i in st.loc[pid[cur][would], k].nlargest(6).index))

    # Rebounds for each 36 minutes. Only for the match on the Build your card screen. It goes in the file only if odd and even games agree at 0.6 or more.
    reb_v = reb_pct = pd.Series(np.nan, index=pid[cur])
    box = minutes(who, {int(g): v for g, v in half.items()})
    if box is not None and len(box):
        rate = lambda r_, b_: 36 * r_.groupby("PLAYER_ID").size().reindex(pid[cur]).fillna(0) / b_.groupby("PLAYER_ID").m.sum().reindex(pid[cur]).replace(0, np.nan)
        odd_r = reb.GAME_ID.map(half).fillna(False).to_numpy(bool)
        rv, r_odd, r_even = rate(reb, box), rate(reb[odd_r], box[box.odd]), rate(reb[~odd_r], box[~box.odd])
        agree, near = r_odd.reindex(pid[cur_std]).corr(r_even.reindex(pid[cur_std])), st.corrwith(rv).abs()
        if agree >= .6:
            reb_v, reb_pct = rv, rv.rank(pct=True).mul(100).round()
        print(f"rebounds: {len(reb)} by players, {rv.mean():.1f} for each 36 minutes (mean of the cards), odd against even games {agree:.2f}: {'used' if agree >= .6 else 'LEFT OUT (rule 0.6)'}. "
              f"Nearest play-style number: {near.idxmax()} ({st[near.idxmax()].corr(rv):+.2f}). The 5 highest: " + ", ".join(f"{name[i]} {rv[i]:.1f}" for i in rv.nlargest(5).index))

    setup = created(embed, who, team, set(pid[cur].tolist()))
    stat_line, stat_now, stat_past, stat_scale = same_stats(who, name, set(pid[cur].tolist()), [(int(pid[j]), int(season[j])) for j in O])

    # defense, from last season's matchups. "3 and D" = a three-point tag and a load in the top fifth.
    zl = np.array([lastz[q] for q in pid[last]])
    sl = np.sort(zl, axis=0)
    tag_last = pd.Series([tags_of(np.array([np.searchsorted(sl[:, k], r[k], side="right") * 100 // len(zl) for k in range(5)]))[0] for r in zl], index=pid[last])
    dfs, load = defense(NOW - 1, pos if pos is not None else pd.Series(dtype=object), tag_last, name)
    cut = load.quantile(.8)

    players, three_d = [], []
    for k, r in enumerate(cur):
        p, tags, here = int(pid[r]), tags_of(zp[k]), {"x": round(float(xy[r, 0]), 3), "y": round(float(xy[r, 1]), 3)}
        sc, mine = score.get(r), sorted((y, i) for (y, q), i in where.items() if q == pid[r])
        dfn = dfs.get(p)
        both = bool(dfn and load[p] >= cut and {"Corner spacer", "Above-the-break shooter"} & set(tags))
        three_d += [name[p]] if both else []
        mix = None if kind[r] == "standard" else {"own_weight": round(fga[r] / (fga[r] + (K_OWN if kind[r] == "own" else K_POS)), 2),
                                                 **({"position": pos[p]} if kind[r] == "position" else {"last_season": NOW - 1})}
        drift = None if sc is None or np.isnan(move[sc]) else {"move": round(float(move[sc]), 3), "ratio": round(float(move[sc] / floor[sc]), 1),
                                                                "notable": bool(move[sc] >= median_move and move[sc] / floor[sc] > 2)}
        sh = shares(cm[r:r + 1])[0]
        players.append({
            "id": p, "name": name[p], "team": team.get(p, ""), "fga": int(fga[r]), **here, "card": kind[r], "mix": mix,
            "zones": {"share": np.round(zs[k] * 100).astype(int).tolist(), "pct": zp[k].astype(int).tolist()}, "tags": tags,
            "zone_change": np.round((zr[k] - lastz[p]) * 100).astype(int).tolist() if p in lastz and fga[r] >= PROV_MIN else None,
            "last_tag": tag_last.get(p),
            "defense": dfn, "three_and_d": both,
            "eff": {"efg": pc(efg[k]), "xefg": pc(xefg[k]), "ts": pc(ts[k]), "zone_att": z_att[k].tolist(),
                    "zone_efg": [pc(m * w / a_) if a_ else None for m, a_, w in zip(z_made[k], z_att[k], worth)]},
            "uniqueness": None if sc is None else int(unique[sc]), "focus": None if sc is None else int(focus[sc]), "drift": drift,
            "style": {"share": [None if pd.isna(v) else int(round(v)) for v in st.iloc[k]], "pct": [None if pd.isna(v) else int(v) for v in st_pct.iloc[k]]}, "role": role[k],
            "created": setup.get(p), "dna": [round(float(v), 3) for v in e[r]] if r in slot else None,
            "stats": stat_line.get(p), "stat_twins": stat_now.get(p, []), "past_stat_twins": stat_past.get(p, []),
            "reb": None if pd.isna(reb_pct.iloc[k]) else {"v": round(float(reb_v.iloc[k]), 1), "pct": int(reb_pct.iloc[k])},
            "dna_twins": twins(r, "dna") if r in slot else [], "spot_twins": twins(r, "spot") if r in slot else [],
            "past_dna_twins": past_twins(r, "past_dna") if r in slot else [], "past_spot_twins": past_twins(r, "past_spot") if r in slot else [],
            "career": [{"season": int(y), "x": round(float(xy[i, 0]), 3), "y": round(float(xy[i, 1]), 3)} for y, i in mine],
            "attempts_map": np.round(sh[0] * 10000).astype(int).ravel().tolist(), "made_map": np.round(sh[1] * 10000).astype(int).ravel().tolist(),
        })
    print(f"3 and D ({len(three_d)}): " + ", ".join(three_d))

    # teams: every shot of this season, by the team that took it. The same map process and the same two axes as the players.
    d_t = shots_now.dropna(subset=["TEAM_NAME"])
    tn = sorted(d_t.TEAM_NAME.unique())
    took = d_t.groupby(["TEAM_NAME", "PLAYER_ID"]).size()
    d_t = d_t.assign(PLAYER_ID=d_t.TEAM_NAME.map({t: k for k, t in enumerate(tn)}))
    sh_t = shares(matched(d_t, pd.MultiIndex.from_product([[NOW], range(len(tn))], names=KEY)))
    xy_t = p2.transform(sh_t[:, 0].reshape(len(tn), -1) * NX * NY) * flip
    gt = d_t[d_t.ZONE >= 0].groupby(["PLAYER_ID", "ZONE"]).SHOT_MADE_FLAG.agg(["size", "sum"]).unstack(fill_value=0)
    t_att, t_made = (gt[q].reindex(index=range(len(tn)), columns=range(5), fill_value=0).to_numpy() for q in ("size", "sum"))
    teams = [{"name": t, "fga": int(t_att[k].sum()), "x": round(float(xy_t[k, 0]), 3), "y": round(float(xy_t[k, 1]), 3),
              "eff": {"efg": pc((t_made[k] * worth).sum() / t_att[k].sum()), "xefg": pc((t_att[k] * lg_efg).sum() / t_att[k].sum()), "ts": None,
                      "zone_att": t_att[k].tolist(), "zone_efg": [pc(m_ * w / a_) if a_ else None for m_, a_, w in zip(t_made[k], t_att[k], worth)]},
              "roster": [[int(q), int(v)] for q, v in took[t].sort_values(ascending=False).items()],
              "attempts_map": np.round(sh_t[k, 0] * 10000).astype(int).ravel().tolist(), "made_map": np.round(sh_t[k, 1] * 10000).astype(int).ravel().tolist()}
             for k, t in enumerate(tn)]
    by_x = np.argsort(xy_t[:, 0])
    print(f"teams: {len(teams)}. Axis 1 low: " + ", ".join(tn[k] for k in by_x[:3]) + " | high: " + ", ".join(tn[k] for k in by_x[-3:])
          + f". Team spread on axis 1 = {xy_t[:, 0].std() / xy[T, 0].std():.2f} of the player spread")

    # history: every full player-season of the past seasons, with twins among the current cards and among past seasons
    mine = pid[O][:, None] == pid[T][None, :]
    self_ = pid[O][:, None] == pid[O][None, :]
    h_order = {"now_dna": nearest(e[O] @ e[T].T, u[O] @ u[T].T, mine), "now_spot": nearest(a[O] @ a[T].T, None, mine),
               "past_dna": nearest(e[O] @ e[O].T, u[O] @ u[O].T, self_), "past_spot": nearest(a[O] @ a[O].T, None, self_)}
    old_shots = df[df.SEASON != NOW]
    team_old = old_shots.groupby(KEY).TEAM_NAME.agg(lambda t: t.mode()[0]) if old_shots.TEAM_NAME.notna().any() else {}
    pack = lambda v, top: base64.b64encode(np.round(v / top * 255).astype(np.uint8).tobytes()).decode()
    seasons, hist, tag_old, lg_old = {}, [None] * len(O), {}, {}
    for y in PAST:
        rows = np.flatnonzero(season[O] == y)
        d_y = old_shots[old_shots.SEASON == y]
        zy = zone_shares(d_y, pid[O][rows])
        sy = np.sort(zy, axis=0)
        py_ = np.array([np.searchsorted(sy[:, k], zy[:, k], side="right") for k in range(5)]).T * 100 // len(zy)
        gy = d_y[d_y.ZONE >= 0].groupby(["PLAYER_ID", "ZONE"]).SHOT_MADE_FLAG.agg(["size", "sum"]).unstack(fill_value=0)
        ya, ym = (gy[q].reindex(index=pid[O][rows], columns=range(5), fill_value=0).to_numpy() for q in ("size", "sum"))
        ly = gy["sum"].sum().reindex(range(5)).to_numpy() / gy["size"].sum().reindex(range(5)).to_numpy() * worth
        lm = shares(cm[O[rows]].sum(0, keepdims=True))[0]
        seasons[int(y)] = {"league_zone_efg": [pc(v) for v in ly], "league_fg_map": np.round(lm[1] / lm[0] * 1000).astype(int).ravel().tolist()}
        tag_old.update({(int(y), int(q)): tags_of(v)[0] for q, v in zip(pid[O][rows], py_)})
        lg_old[int(y)] = (gy["size"].sum().reindex(range(5)).to_numpy(), ly)
        for k, j in enumerate(rows):
            r = O[j]
            sh = shares(cm[r:r + 1])[0]
            top = sh[0].max()

            def near(kind_, cols, past):
                o, sim = h_order[kind_]
                res = []
                for q in o[j]:
                    if len(res) == 5 or not np.isfinite(sim[j, q]):
                        break
                    if pid[cols[q]] not in [t["id"] for t in res]:
                        res.append({"id": int(pid[cols[q]]), "sim": round(float(sim[j, q]), 3), **({"season": int(season[cols[q]]), "name": name[pid[cols[q]]]} if past else {})})
                return res
            hist[j] = {
                "id": int(pid[r]), "name": name[pid[r]], "season": int(y), "team": team_old.get((y, pid[r]), ""), "fga": int(fga[r]),
                "x": round(float(xy[r, 0]), 3), "y": round(float(xy[r, 1]), 3), "card": "standard", "tags": tags_of(py_[k]),
                "zones": {"share": np.round(zy[k] * 100).astype(int).tolist(), "pct": py_[k].astype(int).tolist()},
                "eff": {"efg": pc((ym[k] * worth).sum() / ya[k].sum()), "xefg": pc((ya[k] * ly).sum() / ya[k].sum()), "ts": None, "zone_att": ya[k].tolist(),
                        "zone_efg": [pc(m_ * w / a_) if a_ else None for m_, a_, w in zip(ym[k], ya[k], worth)]},
                "peak": int(round(top * 10000)), "att": pack(sh[0], top), "made": pack(sh[1], top),
                "now_dna": near("now_dna", T, False), "now_spot": near("now_spot", T, False),
                "past_dna": near("past_dna", O, True), "past_spot": near("past_spot", O, True)}

    # champions: the regular-season shots of the NBA champion of each past season, as one team. For the comparison on the Teams screen.
    parts, k_c, champs = [], [], []
    for y, nickname in CHAMPS.items():
        d_y = old_shots[(old_shots.SEASON == y) & old_shots.TEAM_NAME.fillna("").str.endswith(nickname)]
        if len(d_y):
            parts.append(d_y.assign(WHO=d_y.PLAYER_ID, PLAYER_ID=len(k_c)))
            k_c.append(y)
        else:
            print(f"champions: no shots found for the {y} {nickname}")
    if k_c:
        d_c = pd.concat(parts, ignore_index=True)
        sh_c = shares(matched(d_c, pd.MultiIndex.from_arrays([k_c, range(len(k_c))], names=KEY)))
        xy_c = p2.transform(sh_c[:, 0].reshape(len(k_c), -1) * NX * NY) * flip
        for k, y in enumerate(k_c):
            d_y = d_c[d_c.PLAYER_ID == k]
            gc = d_y[d_y.ZONE >= 0].groupby("ZONE").SHOT_MADE_FLAG.agg(["size", "sum"]).reindex(range(5), fill_value=0)
            c_att, c_made, (l_att, l_efg) = gc["size"].to_numpy(), gc["sum"].to_numpy(), lg_old[y]
            champs.append({
                "name": d_y.TEAM_NAME.iloc[0], "season": int(y), "fga": int(c_att.sum()), "x": round(float(xy_c[k, 0]), 3), "y": round(float(xy_c[k, 1]), 3),
                "eff": {"efg": pc((c_made * worth).sum() / c_att.sum()), "xefg": pc((c_att * l_efg).sum() / c_att.sum()), "ts": None,
                        "zone_att": c_att.tolist(), "zone_efg": [pc(m_ * w / a_) if a_ else None for m_, a_, w in zip(c_made, c_att, worth)]},
                "league": {**seasons[y], "zone_share": np.round(l_att / l_att.sum(), 4).tolist(), "efg": pc((l_att * l_efg).sum() / l_att.sum())},
                "roster": [{"id": int(q), "v": int(v), "name": name[q], "tag": tag_old[(y, q)], "x": round(float(xy[where[(y, q)], 0]), 3), "y": round(float(xy[where[(y, q)], 1]), 3)}
                           for q, v in d_y.groupby("WHO").size().sort_values(ascending=False).items() if (y, q) in tag_old],
                "attempts_map": np.round(sh_c[k, 0] * 10000).astype(int).ravel().tolist(), "made_map": np.round(sh_c[k, 1] * 10000).astype(int).ravel().tolist()})
        print("champions: " + ", ".join(f"{q['season']} {q['name']} ({q['fga']} shots, {len(q['roster'])} players with a card)" for q in champs))

    # league time-lapse: where all players shot in each season, with the same whole-foot process
    lapse = []
    for y in range(LAPSE_FROM, NOW + 1):
        if y == NOW:
            d_y = df[df.SEASON == y]
            fx, fy, three_y = d_y.FX.to_numpy(), d_y.FY.to_numpy(), d_y.THREE.to_numpy(bool)
        else:                                            # every NBA season takes one path, so the series has one rule for a three
            try:
                d_y = pull(y)
            except (OSError, AttributeError, requests.RequestException) as err:
                print(f"time-lapse: season {y} skipped, no shot file ({type(err).__name__}: {err})")
                continue
            fx, fy = np.round(d_y.LOC_X.to_numpy() / 10), np.round(d_y.LOC_Y.to_numpy() / 10 - OFFSET_Y) + OFFSET_Y
            three_y = d_y.SHOT_TYPE.str.contains("3PT").to_numpy() if "SHOT_TYPE" in d_y else zone_of(d_y.LOC_X.to_numpy(), d_y.LOC_Y.to_numpy()) >= 3
        m = np.zeros((NY, NX))
        for a_ in (-.25, .25):
            for b_ in (-.25, .25):
                np.add.at(m, (np.clip(((fy + b_) * 10 + 50) // 20, 0, NY - 1).astype(int), np.clip(((fx + a_) * 10 + 250) // 20, 0, NX - 1).astype(int)), 1)
        m = gaussian_filter(m, 1)
        m /= m.sum()
        lapse.append({"season": int(y), "three": round(float(three_y.mean()) * 100, 1), "peak": int(round(m.max() * 10000)), "att": pack(m, m.max())})
    print("time-lapse, threes as a share of shots: " + ", ".join(f"{q['season']} {q['three']}" for q in lapse))

    out = pathlib.Path("site_data")
    out.mkdir(exist_ok=True)
    (out / "league.json").write_text(json.dumps(lapse, separators=(",", ":")))
    (out / "teams.json").write_text(json.dumps(teams, separators=(",", ":")))
    (out / "champions.json").write_text(json.dumps(champs, separators=(",", ":")))
    (out / "history.json").write_text(json.dumps({"seasons": seasons, "players": hist}, separators=(",", ":")))
    (out / "players.json").write_text(json.dumps(players, separators=(",", ":")))
    (out / "meta.json").write_text(json.dumps({
        "season": NOW, "built": datetime.date.today().isoformat(), "players": len(cur_std), "own_mix": len(own), "position_mix": len(by_pos),
        "min_attempts": MIN_FGA, "provisional_min": PROV_MIN, "k_own": K_OWN, "k_position": K_POS, "pool": POOL,
        "median_move": round(median_move, 3), "map_shape": [NY, NX], "atlas_explained": [round(float(v), 3) for v in p2.explained_variance_ratio_],
        "history_seasons": [PAST[0], PAST[-1]], "zones": ZONES, "league_zone_efg": [pc(v) for v in lg_efg], "league_ts": pc(lg_ts),
        "league_fg_map": np.round(lg_map[1] / lg_map[0] * 1000).astype(int).ravel().tolist(), "defense_season": NOW - 1, "last_game": str(shots_now.GAME_ID.max()),
        "style": list(st.columns), "role_names": {k: ROLE[k] for k in on}, "role_min": ROLE_MIN, "stat_names": [*STAT.values(), "FG%"], "stat_gate": [STAT_GAMES, STAT_MIN], "stat_scale": stat_scale, "late": late,
        "movement_share_by_season": {int(k): round(float(v), 3) for k, v in share.items()},
    }, indent=1))
    print(f"\nwrote {len(players)} cards, {(out / 'players.json').stat().st_size / 1e6:.1f} MB, and {len(hist)} past player-seasons, {(out / 'history.json').stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
