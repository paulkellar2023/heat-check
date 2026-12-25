"""Heat Check: short player notes, written by a language model from the numbers of the build.

Run after build_now.py, in the same folder. It reads site_data/players.json and writes site_data/notes.json.
Each note is 2 sentences. The model gets only the facts listed in facts() and is told to add nothing else.

A note is written again only when the player's picture changes (his team, shot name, role, or a number
that moves into another band). notes_cache.json keeps the notes between runs, so most weeks need few calls.

The key comes from the environment (ANTHROPIC_API_KEY). With no key, or if the service gives an error,
the script keeps the notes that are still valid and ends without an error. The build must not fail because of a note.

Run:  python notes.py
"""
import hashlib
import json
import os
import pathlib
import re
import time

import requests

MODEL = os.environ.get("NOTES_MODEL") or "claude-haiku-5-5"
URL, MAX_NEW, MAX_WORDS = "https://api.anthropic.com/v1/messages", 400, 60
ZONE = {"rim": "at the rim", "short": "short range", "mid": "midrange", "corner3": "corner threes", "above3": "above-the-break threes"}
RULES = """You write short notes about NBA players for a fan site about where players shoot.
You get facts about one player's current season. Write exactly 2 sentences, at most 45 words in total, in plain English that an average fan understands.
Use only the facts you are given. Add nothing that you know about the player from elsewhere: no history, awards, injuries, trades, age, nicknames or opinions about his talent.
Use at most 2 numbers, and only numbers that are in the facts. Do not start with his name. Write no lists, no quotation marks and no dashes as punctuation.
"More than N% of players" means he does that thing more often than most players. It is not a measure of how good he is."""


def band(v, step):
    return None if v is None else int(round(v / step) * step)


def facts(p, meta):
    """The facts the model may use, as short lines. Also the key: the same facts in bands, so a small change in a number does not ask for a new note."""
    z, e, st = p["zones"], p.get("eff") or {}, p.get("style")
    hi = max(range(5), key=lambda k: z["pct"][k])
    lines = [f"Team: {p.get('team')}", f"Shots this season: {p['fga']}", f"Shot name on his card: {p['tags'][0]}",
             f"The zone he uses most, against other players: {ZONE.get(meta['zones'][hi], meta['zones'][hi])}, {round(z['share'][hi])}% of his shots, more than {min(round(z['pct'][hi]), 99)}% of players"]
    key = [p.get("team"), p["tags"][0], p.get("role"), meta["zones"][hi], band(z["pct"][hi], 20)]
    if p.get("role"):
        lines.append(f"Role name on his card (what he does most, against other players): {p['role']}")
    if st and meta.get("style"):
        top = max(range(len(meta["style"])), key=lambda k: st["pct"][k] if st["pct"][k] is not None else -1)
        low = min(range(len(meta["style"])), key=lambda k: st["pct"][k] if st["pct"][k] is not None else 101)
        lines.append(f"Play style he shows most: {meta['style'][top]}, more than {min(st['pct'][top], 99)}% of players. Least: {meta['style'][low]}")
        key += [meta["style"][top], meta["style"][low]]
    if e.get("efg") is not None and p["fga"] >= 200:
        gap = e["efg"] - e["xefg"]
        lines.append(f"His eFG% is {e['efg']:.1f}. An average shooter would get {e['xefg']:.1f} from the same spots" + (" (about the same)" if abs(gap) < 2 else ""))
        key.append(band(gap, 3))
    if p["fga"] < 200:
        lines.append("He has few shots so far, so this is an early picture")
    if p.get("stats"):
        s = p["stats"]
        lines.append(f"Per game: {s[0]} points, {s[1]} rebounds, {s[2]} assists")
        key += [band(s[0], 4), band(s[1], 3), band(s[2], 3)]
    if p.get("three_and_d"):
        lines.append("Last season he guarded high scorers and he has a three-point shot name (a '3 and D' player)")
        key.append("3d")
    return "\n".join(lines), hashlib.sha1(json.dumps(key).encode()).hexdigest()[:12]


def ask(text, api_key):
    """One note from the model. Returns the text, or raises with the reason."""
    for wait in (0, 5, 20):
        time.sleep(wait)
        r = requests.post(URL, timeout=60, headers={"x-api-key": api_key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
                          json={"model": MODEL, "max_tokens": 150, "system": RULES, "messages": [{"role": "user", "content": text}]})
        if r.status_code not in (429, 500, 502, 503, 529):
            break
    if r.status_code != 200:
        raise RuntimeError(f"HTTP {r.status_code}: {r.text[:200]}")
    return "".join(b.get("text", "") for b in r.json()["content"] if b.get("type") == "text")


def clean(text):
    """The note as it goes on the site, or None if it breaks a rule."""
    t = " ".join(re.sub(r"\s*[\u2014\u2013]\s*", ", ", text).split()).strip('"')
    return t if t and len(t.split()) <= MAX_WORDS else None


def main():
    out = pathlib.Path("site_data")
    players, meta = json.load(open(out / "players.json")), json.load(open(out / "meta.json"))
    f = pathlib.Path("notes_cache.json")
    cache = json.load(open(f)) if f.exists() else {}
    api_key, notes, new, stop = os.environ.get("ANTHROPIC_API_KEY"), {}, 0, None
    for p in players:
        text, key = facts(p, meta)
        old = cache.get(str(p["id"]))
        if old and old["key"] == key:
            notes[str(p["id"])] = old["text"]
        elif api_key and not stop and new < MAX_NEW:
            try:
                note = clean(ask(f"Player: {p['name']}\n{text}", api_key))
            except Exception as e:
                stop = f"{type(e).__name__}: {e}"
                continue
            if note:
                cache[str(p["id"])] = {"key": key, "text": note}
                notes[str(p["id"])] = note
                new += 1
    f.write_text(json.dumps(cache, indent=0, sort_keys=True))
    (out / "notes.json").write_text(json.dumps({"model": MODEL, "notes": notes}, separators=(",", ":")))
    why = "no key in ANTHROPIC_API_KEY, so no new notes" if not api_key else f"stopped: {stop}" if stop else "all calls worked"
    print(f"notes: {len(notes)} of {len(players)} players have a note, {new} new this run, model {MODEL}. {why}")


if __name__ == "__main__":
    main()
