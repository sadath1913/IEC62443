"""Keeps the in-app help (frontend/src/content/guidance.js) honest: the level names, the
evidence gate and the SL range quoted to users must match what the server actually enforces."""
import json
import re
from pathlib import Path

from django.conf import settings
from django.test import SimpleTestCase, tag

from .maturity import GATE_REQUIREMENTS, ML_LABELS
from . import security_levels

GUIDANCE = Path(settings.BASE_DIR).parent / 'frontend' / 'src' / 'content' / 'guidance.js'


def _const(text, name):
    m = re.search(rf'export const {name} = (\{{.*?\}});', text)
    assert m, f'{name} not found in guidance.js'
    return json.loads(m.group(1))


class GuidanceMatchesServerTests(SimpleTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        if not GUIDANCE.exists():          # e.g. backend-only Docker image
            from unittest import SkipTest
            raise SkipTest('frontend sources not available')
        cls.text = GUIDANCE.read_text(encoding='utf-8')

    def test_ml_names_match_server_labels(self):
        names = _const(self.text, 'ML_NAMES')
        for level, label in ML_LABELS.items():
            self.assertEqual(names[str(level)], label.split(' — ')[0].strip(), f'ML{level}')

    def test_evidence_gate_matches_server(self):
        gates = _const(self.text, 'ML_GATES')
        self.assertEqual({k: tuple(v) for k, v in gates.items()},
                         {str(k): tuple(v) for k, v in GATE_REQUIREMENTS.items()})

    def test_sl_scale_matches_server(self):
        rng = _const(self.text, 'SL_RANGE')
        self.assertEqual(rng, {'min': 0, 'max': 4})
        # the server validates SL-T / SL-A values against the same 0..4 range
        self.assertEqual(getattr(security_levels, 'SL_MAX', 4), rng['max'])

    def test_foundational_requirement_names_match_server(self):
        found = re.findall(r"code: 'FR(\d)', abbr: '(\w+)',\s+name: '([^']+)'", self.text)
        self.assertEqual(len(found), 7)
        for num, abbr, name in found:
            server = security_levels.FR_NAMES[int(num)]
            self.assertEqual(f'{abbr} — {name}'.lower(), server.lower(), f'FR{num}')
