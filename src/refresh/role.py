"""What kind of work a job is, from its title, measured against the work Eric is aiming for (roles.json).
family(title) -> "core" | "adjacent" | "sales" | "other" | "off". 'off' = needs a trade, licence or technical background he does not have."""
import json, os, re

R = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "roles.json")))
_rx = lambda k: re.compile("|".join("(?:%s)" % p for p in R[k]), re.I)
KEEP, OFF, CORE, ADJ, SALES = (_rx(k) for k in ("keep", "off", "core", "adjacent", "sales"))


def family(title):
    t = (title or "").lower()
    if not t.strip(): return "other"
    if OFF.search(t) and not KEEP.search(t): return "off"
    if SALES.search(t): return "sales"  # "Sales Associate" is a sales job, not an office one
    if CORE.search(t): return "core"
    if ADJ.search(t): return "adjacent"
    return "other"


def role_score(title):
    f = family(title)
    return f, R["score"][f], R["label"][f]
