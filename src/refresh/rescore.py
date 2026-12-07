"""Re-apply the current rules (role.py, score.py, read_postings.can_get) to jobs already in the database. No network.
Usage (from src/refresh): python3 rescore.py --existing EXISTING.json --profile PROFILE.json --out RESCORE.json
EXISTING.json: the `jobs` collection as a JSON list. RESCORE.json: [{id, patch: {fit, fitWhy, canGet}}] for jobs whose values change.
Never touches status, firstSeen or the posting facts. Run it after changing roles.json, keywords.json or the weights."""
import argparse, json
from score import score
from read_postings import can_get


def rescore(existing, profile):
    out = []
    for j in existing:
        if not j.get("id") or (j.get("title") or "Saved job") == "Saved job": continue
        fit, why = score(j, profile, j.get("minutes"))
        patch = {k: v for k, v in (("fit", fit), ("fitWhy", why), ("canGet", can_get(j.get("read"), j.get("title")))) if j.get(k) != v}
        if patch: out.append({"id": j["id"], "patch": patch})
    return out


if __name__ == "__main__":
    a = argparse.ArgumentParser(); a.add_argument("--existing", required=True); a.add_argument("--profile"); a.add_argument("--out", required=True)
    o = a.parse_args()
    ex = json.load(open(o.existing)); prof = json.load(open(o.profile)) if o.profile else {}
    out = rescore(ex, prof); json.dump(out, open(o.out, "w"), indent=1)
    labels = {}
    for w in out:
        l = (w["patch"].get("canGet") or {}).get("label")
        if l: labels[l] = labels.get(l, 0) + 1
    print("jobs read: %d, changed: %d, new labels among changed: %s" % (len(ex), len(out), labels))
