import unittest
from role import family


class T(unittest.TestCase):
    def test_families(self):
        for title, want in [
            ("Legislative Correspondent", "core"), ("Policy Associate", "core"), ("Government Affairs Intern", "core"), ("Program Assistant", "core"),
            ("CONGRESSIONAL AND LEGISLATIVE SPECIALIST", "core"), ("Research Assistant", "core"), ("Junior Media Relations / Public Affairs", "core"),
            ("Administrative Support Specialist", "adjacent"), ("Human Resources Coordinator", "adjacent"), ("Management Trainee", "adjacent"),
            ("911 Emergency Dispatcher", "adjacent"), ("Client Experience Associate", "adjacent"), ("Paralegal Specialist", "adjacent"),
            ("Entry Level Sales Representative", "sales"), ("Sales Associate", "sales"),
            ("Mason", "off"), ("Pipefitter", "off"), ("Animal Keeper", "off"), ("Cook", "off"), ("Pega Software Developer", "off"), ("Deportation Officer", "off"),
            ("Case Officer", "off"), ("Security Guard", "off"), ("Auditor", "off"), ("IT Specialist (INFOSEC)", "off"), ("Physical Therapy Assistant", "off"),
            ("Student Trainee (Program Analysis)", "off"), ("Maintenance Worker (MVO)", "off"),
            ("Associate Program Officer", "core"), ("Administrative Officer", "adjacent"), ("Contract Specialist", "adjacent"), ("Policyholder Services Rep", "other"),
            ("", "other")]:
            self.assertEqual(family(title), want, title)


if __name__ == "__main__":
    unittest.main()
