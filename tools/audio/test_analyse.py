"""Signal checks with synthetic input. No original media needed."""
import unittest

import numpy as np

from analyse import RATE, analyse


class SoundStudy(unittest.TestCase):
    def test_sine_level_and_band(self):
        t = np.arange(RATE) / RATE
        values, shape = analyse(.5*np.sin(2*np.pi*500*t))
        self.assertEqual(values['rms_dbfs'], -9.03)
        self.assertEqual(values['band_250_1000_dbfs'], -9.03)
        self.assertEqual(values['peaks_hz'].split()[0], '500')
        self.assertEqual(float(values['peaks_db_rel'].split()[0]), 0)
        self.assertEqual(len(shape['envelope']), 100)
        self.assertEqual(values['mod_hz'], '')

    def test_calibration_rhythm(self):
        t = np.arange(RATE*4) / RATE
        x = (.5+.2*np.sin(2*np.pi*16*t))*np.sin(2*np.pi*472*t)
        values, _ = analyse(x)
        self.assertEqual(values['mod_hz'], 16)
        self.assertGreater(values['mod_fraction'], .95)
        self.assertEqual(values['peaks_hz'].split()[0], '472')

    def test_twin_fans_resolve_in_half_second(self):
        t = np.arange(RATE//2) / RATE
        x = .5*np.sin(2*np.pi*1182*t) + .25*np.sin(2*np.pi*1204*t)
        values, _ = analyse(x)
        self.assertEqual(values['peaks_hz'].split()[:2], ['1182', '1204'])
        a, b = map(float, values['peaks_db_rel'].split()[:2])
        self.assertAlmostEqual(a-b, 6, places=1)

    def test_silence_and_short_windows_are_rejected(self):
        for x in (np.zeros(RATE), np.ones(RATE//2-1)):
            with self.assertRaises(ValueError):
                analyse(x)


if __name__ == '__main__':
    unittest.main()
