import unittest
from score import score, commute_score, estimate_minutes

P = {"keywords_for_job_matching": ["policy", "research", "legislative", "writing"], "target_roles_implied": ["program analyst"]}


class T(unittest.TestCase):
    def test_perfect(self):
        j = {"title": "Program Analyst, Policy Research", "summary": "legislative writing research policy", "entry": "yes", "clearance": "none"}
        self.assertEqual(score(dict(j, payMin=60000), P, 10)[0], 100)

    def test_unknowns(self):
        j = {"title": "Clerk", "summary": "", "entry": "unknown", "clearance": "unknown"}
        self.assertEqual(score(j, P, 10)[0], round(100 * (.35 * .7 + .25 * .4 + .15 * .5 + .10 * .5 + .15 * 1)))  # 62: a clerk is office work

    def test_required_clearance_and_far(self):
        j = {"title": "Program Analyst", "summary": "", "entry": "no", "clearance": "required"}
        self.assertEqual(score(dict(j, payMin=40000), P, 70)[0], round(100 * .35 * 1))  # 35: right kind of work, everything else against it

    def test_sponsor_is_below_none(self):
        base = {"title": "Program Analyst", "summary": "", "entry": "yes"}
        self.assertLess(score(dict(base, clearance="sponsor"), P, 20)[0], score(dict(base, clearance="none"), P, 20)[0])

    def test_why_has_three_plain_reasons(self):
        why = score({"title": "Program Analyst", "summary": "policy", "entry": "yes", "clearance": "sponsor"}, P, 20)[1]
        self.assertEqual(len(why), 3)
        self.assertTrue(all(isinstance(w, str) and len(w) < 90 for w in why))

    def test_whole_words_only(self):
        # 'policy' must not match 'policyholder'
        self.assertEqual(score({"title": "Policyholder Services Rep", "summary": "", "entry": "unknown", "clearance": "unknown"}, P, None)[0],
                         score({"title": "Services Rep", "summary": "", "entry": "unknown", "clearance": "unknown"}, P, None)[0])

    def test_any_field_entry_job_scores_high(self):
        # not tailored to the degree: an entry-level $55k job with no topic match still scores well
        j = {"title": "Client Experience Associate", "summary": "", "entry": "yes", "clearance": "none", "payMin": 55000}
        self.assertGreaterEqual(score(j, P, 15)[0], 85)

    def test_kind_of_work_decides(self):
        base = {"summary": "", "entry": "yes", "clearance": "none", "payMin": 60000}
        policy, office, sales, trade = (score(dict(base, title=x), {}, 20)[0] for x in ("Legislative Assistant", "Office Coordinator", "Entry Level Sales Representative", "Pipefitter"))
        self.assertGreater(policy, office); self.assertGreater(office, sales); self.assertGreater(sales, trade)
        self.assertLessEqual(trade, 25)

    def test_read_facts_beat_the_title_guess(self):
        j = {"title": "Program Assistant", "summary": "", "entry": "yes", "clearance": "unknown"}
        self.assertLess(score(dict(j, read={"from": "posting", "years": 4}), {}, 20)[0], score(j, {}, 20)[0])
        self.assertLess(score(dict(j, read={"from": "posting", "clearance": "required", "activeAtHire": True}), {}, 20)[0], score(j, {}, 20)[0])

    def test_first_reason_is_the_kind_of_work(self):
        self.assertEqual(score({"title": "Mason", "entry": "yes", "clearance": "none"}, {}, 20)[1][0], "Needs a trade, licence or technical background")

    def test_bands(self):
        self.assertEqual([commute_score(m) for m in (15, 16, 25, 35, 45, 60, 61)], [1, .8, .8, .6, .4, .2, 0])
        self.assertAlmostEqual(estimate_minutes(10), 24)

    def test_no_profile_does_not_crash(self):
        f, why = score({"title": "Analyst", "summary": "", "entry": "yes", "clearance": "none"}, {}, 20)
        self.assertTrue(0 <= f <= 100); self.assertEqual(len(why), 3)


if __name__ == "__main__":
    unittest.main()
