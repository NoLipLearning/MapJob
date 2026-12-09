"""Deterministic fit score (v6): how well a job suits Eric and how likely he is to get it.
fit = round(100 * (0.35*kind_of_work + 0.25*entry + 0.15*clearance + 0.10*pay + 0.15*commute)), capped at 25 when the work needs a trade,
licence or technical background (roles.json). Kind of work comes from the title (role.py) plus a small bonus for words from his profile."""
import re
from role import role_score

W = {"role": .35, "entry": .25, "clearance": .15, "pay": .10, "commute": .15}
ENTRY = {"yes": 1, "maybe": .6, "unknown": .4, "no": 0}
CLEAR = {"none": 1, "sponsor": .7, "preferred": .7, "unknown": .5, "required": 0}
ENTRY_WHY = {"yes": "Entry level", "maybe": "Asks for some experience", "unknown": "Experience level not stated", "no": "Asks for more experience"}
CLEAR_WHY = {"none": "No clearance needed", "sponsor": "Clearance can be sponsored", "preferred": "Clearance preferred, not required", "unknown": "Clearance not stated", "required": "Needs a clearance"}
OFF_CAP = 25  # a job that needs a trade, licence or technical background never ranks above this


def commute_score(minutes):
    for limit, s in ((15, 1), (25, .8), (35, .6), (45, .4), (60, .2)):
        if minutes <= limit: return s
    return 0


def estimate_minutes(miles):
    return miles * 2.4


def _has(text, term):
    return re.search(r"(?<![a-z0-9])" + re.escape(term) + r"(?![a-z0-9])", text) is not None


def _entry(job):
    """The posting's own facts (job['read'], from read_postings) beat the title-level guess."""
    y = (job.get("read") or {}).get("years")
    if isinstance(y, int): return (1, "Asks for %d year%s or less" % (y, "" if y == 1 else "s")) if y <= 1 else (.5, "Asks for 2 years") if y == 2 else (0, "Asks for %d+ years" % y)
    return ENTRY.get(job.get("entry"), ENTRY["unknown"]), ENTRY_WHY.get(job.get("entry"), ENTRY_WHY["unknown"])


def _clear(job):
    r = job.get("read") or {}
    c = r.get("clearance") if r.get("clearance") in CLEAR and r.get("from") != "title" else job.get("clearance")
    if c == "required" and r.get("clearance") == "required" and not r.get("activeAtHire"): return .3, "Needs a clearance (not stated as active at hire)"
    return CLEAR.get(c, CLEAR["unknown"]), CLEAR_WHY.get(c, CLEAR_WHY["unknown"])


def score(job, profile, minutes):
    """fit 0-100 = 35% kind of work + 25% experience asked + 15% clearance + 10% pay + 15% commute; capped at 25 for 'off' work."""
    terms = [t.lower().strip() for t in (profile or {}).get("keywords_for_job_matching", []) + (profile or {}).get("target_roles_implied", []) if t and t.strip()]
    title, desc = (job.get("title") or "").lower(), (job.get("desc") or job.get("summary") or "").lower()
    fam, base, fam_why = role_score(title)
    in_title = [t for t in terms if _has(title, t)]
    in_desc = [t for t in terms if _has(desc, t)]
    role = 0 if fam == "off" else min(1, base + .15 * len(in_title) + .05 * min(3, len(in_desc)))
    entry, entry_why = _entry(job)
    clear, clear_why = _clear(job)
    commute = commute_score(minutes) if minutes is not None else .5
    pm = job.get("payMin")
    pay = .5 if pm is None else (1 if pm >= 50000 else 0)
    fit = round(100 * (W["role"] * role + W["entry"] * entry + W["clearance"] * clear + W["pay"] * pay + W["commute"] * commute))
    if fam == "off": fit = min(fit, OFF_CAP)
    role_why = ("Title matches '" + in_title[0] + "'") if in_title and fam != "off" else fam_why
    rest = [(W["entry"] * entry, entry_why), (W["clearance"] * clear, clear_why),
            (W["pay"] * pay, "Pays $50k or more" if pay == 1 else "Pay not listed" if pm is None else "Pays under $50k"),
            (W["commute"] * commute, ("About %d min drive" % round(minutes)) if minutes is not None else "Drive time unknown")]
    rest.sort(key=lambda r: -r[0])
    return fit, [role_why[:85]] + [r[1] for r in rest[:2]]  # the kind of work always leads: it is the first thing to check
