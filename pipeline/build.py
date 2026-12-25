"""Shot Lab build. Trains the fixed model and writes the data files for the site.
Standalone: it does not need the spike files.

Fixed model (chosen in spike7, do not tune here):
  input   3 court maps per player-season: attempts, made shots, shots off movement
  scaling movement map divided by the league's movement share in that season
  network contrastive CNN, 16 numbers per player-season, 150 epochs
  data    the 6 most recent seasons in the mirror

Provisional cards (chosen in spike8): a rookie with 100 to 299 shots gets a card from
his shots mixed with last season's mean map for his position. No twins, no scores.

Run:  pip install pyarrow
      python build.py          writes site_data/players.json, site_data/meta.json, model.pt
"""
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
import torch.nn.functional as F
from scipy.ndimage import gaussian_filter
from sklearn.decomposition import PCA
from torch import nn

SEASONS, CURRENT = range(2020, 2026), 2025          # 2025 = the 2025-26 season
MIN_FGA, K, NX, NY, EPOCHS = 300, 16, 25, 20, 150
PROV_MIN, PRIOR_K = 100, 25                         # provisional card: least shots, weight of the prior in shots
MOVING = "pull|step back|driving|floating|running|fadeaway|turnaround"
KEY = ["SEASON", "PLAYER_ID"]
# shot zones, as shares of a player's shots. A tag = that zone's share is in the top fifth of the league.
ZONES = ["rim", "short", "mid", "corner3", "above3"]
TAGS = ["Rim-first", "Short-range scorer", "Midrange scorer", "Corner spacer", "Above-the-break shooter"]


def pull(year):
    """One regular season of shots from github.com/shufinskiy/nba_data (Apache-2.0)."""
    f = pathlib.Path(f"shots_{year}.csv")
    if f.exists():
        return pd.read_csv(f)
    index = requests.get("https://raw.githubusercontent.com/shufinskiy/nba_data/main/list_data.txt", timeout=60).text
    url = re.search(rf"^shotdetail_{year}\W+(https?://\S+)", index, re.M).group(1)
    with tarfile.open(fileobj=io.BytesIO(requests.get(url, timeout=300).content), mode="r:xz") as tar:
        df = pd.read_csv(tar.extractfile(tar.getmembers()[0]))
    df.columns = df.columns.str.upper()
    df.to_csv(f, index=False)
    return df


def positions(names):
    """G, F or C for each player name, from ESPN box scores in the sportsdataverse-data
    release files. The join is by name. Returns None if the files cannot be read."""
    f = pathlib.Path("positions_build.csv")
    url = "https://github.com/sportsdataverse/sportsdataverse-data/releases/download/espn_nba_player_boxscores/player_box_{}.parquet"
    cols = ["athlete_display_name", "athlete_position_abbreviation"]
    try:
        box = pd.concat(pd.read_parquet(io.BytesIO(requests.get(url.format(y), timeout=300).content), columns=cols)
                        for y in range(SEASONS[0] + 1, CURRENT + 2)).dropna().drop_duplicates()
        box.to_csv(f, index=False)
    except Exception as e:
        if not f.exists():
            print(f"positions not loaded ({type(e).__name__}: {e}). No provisional cards.")
            return None
        box = pd.read_csv(f)
    clean = lambda v: (v.str.normalize("NFKD").str.encode("ascii", "ignore").str.decode("ascii").str.lower()
                       .str.replace(r"[^a-z ]", "", regex=True).str.replace(r" (jr|sr|ii|iii|iv)$", "", regex=True).str.strip())
    box = box.assign(k=clean(box.iloc[:, 0]), g=box.iloc[:, 1].str[-1])
    return clean(names).map(box[box.g.isin(list("GFC"))].groupby("k").g.agg(lambda v: v.mode()[0]))


def zone_of(x, y):
    """Zone index for each shot. LOC_X and LOC_Y are tenths of a foot from the rim. -1 = heave."""
    d = np.hypot(x, y)
    three = ((np.abs(x) >= 220) & (y <= 89.5)) | (d >= 237.5)
    z = np.select([d < 40, d < 140, ~three, y <= 89.5], [0, 1, 2, 3], 4)
    return np.where(d > 400, -1, z)


def zone_shares(d, players):
    """[player, 5] share of shots in each zone."""
    c = d[d.ZONE >= 0].groupby(["PLAYER_ID", "ZONE"]).size().unstack(fill_value=0).reindex(index=players, columns=range(5), fill_value=0)
    return (c.div(c.sum(1).clip(lower=1), axis=0)).to_numpy()


def tags_of(pct):
    """Tags for one player, strongest first. No zone in the top fifth = mixed diet."""
    return [TAGS[k] for k in np.argsort(-pct) if pct[k] >= 80] or ["Mixed diet"]


def counts4(df, keys):
    """[player-season, 4, NY, NX] shot counts. Category = 2 * made + moving."""
    row = pd.Series(range(len(keys)), index=keys).reindex(pd.MultiIndex.from_frame(df[KEY])).to_numpy()
    ix = np.clip((df.LOC_X.to_numpy() + 250) // 20, 0, NX - 1).astype(int)
    iy = np.clip((df.LOC_Y.to_numpy() + 50) // 20, 0, NY - 1).astype(int)
    c = np.zeros((len(keys), 4, NY, NX), dtype=np.int64)
    np.add.at(c, (row, df.CAT.to_numpy(), iy, ix), 1)
    return c


def shares(c4):
    """Smoothed maps [n, 3, NY, NX] as shares of each player's attempts: attempts, makes, moving."""
    x = np.stack([c4.sum(1), c4[:, 2] + c4[:, 3], c4[:, 1] + c4[:, 3]], 1).astype(float)
    x = gaussian_filter(x, sigma=(0, 0, 1, 1))
    return x / x[:, :1].sum(axis=(2, 3), keepdims=True)


def model_input(c4, s):
    """Network input: square-root maps, movement channel scaled by the season factor s."""
    x = np.sqrt(shares(c4) * NX * NY)
    x[:, 2] *= np.sqrt(s)[:, None, None]
    return x


def train(c4, s, seed=0, batch=256, tau=0.1):
    """Contrastive CNN. Each epoch splits every player's shots into two random halves.
    Returns a function from model input to unit vectors, and saves the weights."""
    dev = "mps" if torch.backends.mps.is_available() else "cpu"
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    enc = nn.Sequential(
        nn.Conv2d(3, 16, 3, 2, 1), nn.ReLU(),
        nn.Conv2d(16, 32, 3, 2, 1), nn.ReLU(),
        nn.Flatten(), nn.Linear(32 * 5 * 7, K),
    ).to(dev)
    t = lambda x: torch.tensor(x, dtype=torch.float32, device=dev)
    opt = torch.optim.Adam(enc.parameters(), lr=1e-3)
    for ep in range(EPOCHS):
        a = rng.binomial(c4, 0.5)
        xa, xb = t(model_input(a, s)), t(model_input(c4 - a, s))
        perm = torch.randperm(len(c4), device=dev)
        for i in range(0, len(c4), batch):
            j = perm[i:i + batch]
            za, zb = F.normalize(enc(xa[j]), dim=1), F.normalize(enc(xb[j]), dim=1)
            logits = za @ zb.T / tau
            y = torch.arange(len(j), device=dev)
            loss = (F.cross_entropy(logits, y) + F.cross_entropy(logits.T, y)) / 2
            opt.zero_grad()
            loss.backward()
            opt.step()
        if ep % 50 == 0 or ep == EPOCHS - 1:
            print(f"epoch {ep:>3}  loss {loss.item():.3f}")
    enc.eval()
    torch.save(enc.state_dict(), "model.pt")

    def embed(x):
        with torch.no_grad():
            return F.normalize(enc(t(x)), dim=1).cpu().numpy()
    return embed


def percentile(v):
    return np.round(100 * pd.Series(v).rank(pct=True).to_numpy()).astype(int)


def main():
    df = pd.concat([pull(y).assign(SEASON=y) for y in SEASONS], ignore_index=True)
    if "SHOT_MADE_FLAG" not in df and "EVENT_TYPE" in df:
        df["SHOT_MADE_FLAG"] = (df.EVENT_TYPE == "Made Shot").astype(int)
    moving = df.ACTION_TYPE.fillna("").str.contains(MOVING, case=False)
    df["CAT"] = 2 * df.SHOT_MADE_FLAG.astype(int) + moving.astype(int)
    df["ZONE"] = zone_of(df.LOC_X.to_numpy(), df.LOC_Y.to_numpy())
    shots_now = df[df.SEASON == CURRENT]
    n = df.groupby(KEY).size()
    keys = n[n >= MIN_FGA].index
    name = df.drop_duplicates("PLAYER_ID").set_index("PLAYER_ID").PLAYER_NAME
    team = df[df.SEASON == CURRENT].groupby("PLAYER_ID").TEAM_NAME.agg(lambda t: t.mode()[0]) if "TEAM_NAME" in df else {}
    # provisional rows: first season in the data, PROV_MIN to MIN_FGA - 1 shots
    pkeys = n[(n >= PROV_MIN) & (n < MIN_FGA) & (n.index.get_level_values("SEASON") == CURRENT)].index
    pkeys = pkeys[(df.groupby("PLAYER_ID").SEASON.min().loc[pkeys.get_level_values("PLAYER_ID")] == CURRENT).to_numpy()]
    c_prov = counts4(df[pd.MultiIndex.from_frame(df[KEY]).isin(pkeys)], pkeys)
    df = df[pd.MultiIndex.from_frame(df[KEY]).isin(keys)]
    odd_game = df.groupby(KEY).GAME_ID.rank(method="dense") % 2 == 1
    season = keys.get_level_values("SEASON").to_numpy()
    pid = keys.get_level_values("PLAYER_ID").to_numpy()
    fga = n[keys].to_numpy()

    c_full, c_odd, c_even = counts4(df, keys), counts4(df[odd_game], keys), counts4(df[~odd_game], keys)
    share = (pd.Series((c_full[:, 1] + c_full[:, 3]).sum((1, 2))).groupby(season).sum()
             / pd.Series(c_full.sum((1, 2, 3))).groupby(season).sum())
    s = (share.mean() / share).loc[season].to_numpy()
    print(f"{len(keys)} player-seasons, {(season == CURRENT).sum()} players in {CURRENT}")

    embed = train(c_full, s)
    e, e_odd, e_even = embed(model_input(c_full, s)), embed(model_input(c_odd, s)), embed(model_input(c_even, s))
    cur = np.flatnonzero(season == CURRENT)
    old = np.flatnonzero(season != CURRENT)

    # atlas: two axes from the attempts maps (location only), fitted on the current season.
    # Signs are fixed so axis 1 points to the rim and axis 2 points to the corners.
    spots = shares(c_full)[:, 0].reshape(len(keys), -1) * NX * NY
    p2 = PCA(2).fit(spots[cur])
    comp = p2.components_.reshape(2, NY, NX)
    sign = np.sign([comp[0, 2, 12], comp[1, 3, 0] + comp[1, 3, NX - 1]])
    xy = p2.transform(spots) * sign
    print("atlas axes explain", np.round(p2.explained_variance_ratio_, 2), "of the variance in the attempts maps")
    for k in range(2):
        order = cur[np.argsort(xy[cur, k])]
        print(f"axis {k + 1} low end : " + ", ".join(name[pid[order[:8]]]))
        print(f"axis {k + 1} high end: " + ", ".join(name[pid[order[-8:]]]))

    # two kinds of twins: "dna" from the network, "spot" from the attempts map alone
    a = np.sqrt(spots)
    a /= np.linalg.norm(a, axis=1, keepdims=True)
    same = pid[cur][:, None] == pid[old][None, :]
    sims = {}
    for kind, v in (("dna", e), ("spot", a)):
        now, then = v[cur] @ v[cur].T, v[cur] @ v[old].T
        np.fill_diagonal(now, -1)
        then[same] = -1
        sims[kind] = (now, then)

    def twins(kind, i):
        S = sims[kind][0]
        return [{"id": int(pid[cur[j]]), "sim": round(float(S[i, j]), 3)} for j in np.argsort(-S[i])[:10]]

    def past_twins(kind, i):
        row = sims[kind][1][i]
        best = pd.Series(row).groupby(pid[old]).idxmax()              # each past player once, at his closest season
        top = best.loc[pd.Series(row[best.to_numpy()], index=best.index).nlargest(5).index].to_numpy()
        return [{"id": int(pid[old[j]]), "name": name[pid[old[j]]], "season": int(season[old[j]]),
                 "sim": round(float(row[j]), 3)} for j in top]

    # scores, with the effect of shot volume removed, then ranked 0 to 100.
    # focus = how alike a player's two half-seasons are. It is high for a narrow shot diet.
    floor = np.linalg.norm(e_odd - e_even, axis=1) / np.sqrt(2)
    near5 = 1 - np.sort(sims["dna"][0], axis=1)[:, -5:].mean(1)
    logn = np.log(fga[cur])
    resid = lambda v: v - np.polyval(np.polyfit(logn, v, 1), logn)
    unique, focus = percentile(resid(near5)), percentile(-resid(floor[cur]))

    # drift from last season: notable only if the move is above the league median AND above twice the player's noise
    where = {(p, y): k for k, (p, y) in enumerate(zip(pid, season))}
    last = np.array([where.get((pid[r], CURRENT - 1), -1) for r in cur])
    move = np.where(last >= 0, np.linalg.norm(e[cur] - e[last], axis=1), np.nan)
    median_move = np.nanmedian(move)

    # zones and tags. Percentiles are against the standard-card players of the current season.
    z_cur = zone_shares(shots_now, pid[cur])
    z_sorted = np.sort(z_cur, axis=0)
    pct_of = lambda z: np.array([np.searchsorted(z_sorted[:, k], z[:, k], side="right") for k in range(5)]).T * 100 // len(cur)
    z_pct = pct_of(z_cur)
    zone_json = lambda z, q: {"share": np.round(z * 100).astype(int).tolist(), "pct": q.astype(int).tolist()}
    first = lambda d: np.array([tags_of(q)[0] for q in pct_of(zone_shares(d, pid[cur]))])
    half = df[df.SEASON == CURRENT]
    t_odd, t_even = first(half[odd_game[half.index]]), first(half[~odd_game[half.index]])
    print("first tag:", pd.Series([tags_of(q)[0] for q in z_pct]).value_counts().to_dict())
    print(f"tags per player: {np.mean([len(tags_of(q)) for q in z_pct]):.2f}. First tag is the same in odd and even games: {(t_odd == t_even).mean():.0%}")

    att = np.round(shares(c_full[cur])[:, 0] * 10000).astype(int)
    made = np.round(shares(c_full[cur])[:, 1] * 10000).astype(int)
    players = []
    for i, r in enumerate(cur):
        mine = np.flatnonzero(pid == pid[r])
        mine = mine[np.argsort(season[mine])]
        ratio = move[i] / floor[r]
        players.append({
            "id": int(pid[r]), "name": name[pid[r]], "team": team.get(pid[r], ""), "fga": int(fga[r]),
            "x": round(float(xy[r, 0]), 3), "y": round(float(xy[r, 1]), 3),
            "zones": zone_json(z_cur[i], z_pct[i]), "tags": tags_of(z_pct[i]),
            "uniqueness": int(unique[i]), "focus": int(focus[i]),
            "drift": None if np.isnan(move[i]) else {"move": round(float(move[i]), 3), "ratio": round(float(ratio), 1),
                                                     "notable": bool(move[i] >= median_move and ratio > 2)},
            "dna_twins": twins("dna", i), "spot_twins": twins("spot", i),
            "past_dna_twins": past_twins("dna", i), "past_spot_twins": past_twins("spot", i),
            "career": [{"season": int(season[b]), "x": round(float(xy[b, 0]), 3), "y": round(float(xy[b, 1]), 3)} for b in mine],
            "attempts_map": att[i].ravel().tolist(), "made_map": made[i].ravel().tolist(),
        })

    # provisional cards: counts + PRIOR_K * last season's mean map for the position
    pos, n_std = positions(name), len(players)
    if pos is not None:
        last_season = season == CURRENT - 1
        P = c_full[last_season] / c_full[last_season].sum((1, 2, 3), keepdims=True)
        by = {g: P[(pos.reindex(pid[last_season]) == g).to_numpy()].mean(0) for g in "GFC"}
        ppid = pkeys.get_level_values("PLAYER_ID").to_numpy()
        ok = pos.reindex(ppid).notna().to_numpy()
        sh = shares(c_prov[ok] + PRIOR_K * np.stack([by[g] for g in pos.loc[ppid[ok]]]))
        pxy = p2.transform(sh[:, 0].reshape(len(sh), -1) * NX * NY) * sign
        z_p = zone_shares(shots_now, ppid[ok])
        q_p = pct_of(z_p)
        for i, p in enumerate(ppid[ok]):
            shots, here = int(n[(CURRENT, p)]), {"x": round(float(pxy[i, 0]), 3), "y": round(float(pxy[i, 1]), 3)}
            players.append({
                "id": int(p), "name": name[p], "team": team.get(p, ""), "fga": shots, **here,
                "zones": zone_json(z_p[i], q_p[i]), "tags": tags_of(q_p[i]),
                "uniqueness": None, "focus": None, "drift": None,
                "dna_twins": [], "spot_twins": [], "past_dna_twins": [], "past_spot_twins": [],
                "career": [{"season": CURRENT, **here}],
                "attempts_map": np.round(sh[i, 0] * 10000).astype(int).ravel().tolist(),
                "made_map": np.round(sh[i, 1] * 10000).astype(int).ravel().tolist(),
                "provisional": {"position": pos[p], "own_weight": round(shots / (shots + PRIOR_K), 2)},
            })
        print(f"{len(players) - n_std} provisional rookie cards ({(~ok).sum()} skipped, no position): "
              + ", ".join(f"{q['name']} {q['fga']}" for q in players[n_std:]))

    out = pathlib.Path("site_data")
    out.mkdir(exist_ok=True)
    (out / "players.json").write_text(json.dumps(players, separators=(",", ":")))
    (out / "meta.json").write_text(json.dumps({
        "season": CURRENT, "built": datetime.date.today().isoformat(), "players": len(cur),
        "provisional_players": len(players) - n_std, "provisional_min": PROV_MIN, "prior_k": PRIOR_K,
        "atlas_explained": [round(float(v), 3) for v in p2.explained_variance_ratio_], "zones": ZONES,
        "training_seasons": [SEASONS[0], SEASONS[-1]], "median_move": round(float(median_move), 3), "map_shape": [NY, NX], "min_attempts": MIN_FGA,
        "movement_share_by_season": {int(k): round(float(v), 3) for k, v in share.items()},
    }, indent=1))
    print(f"\nwrote {len(players)} cards, {(out / 'players.json').stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
