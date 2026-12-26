"""Recompute the workshop listening study from locally supplied reference clips."""
import argparse
import base64
import csv
import json
from pathlib import Path
import subprocess

import numpy as np
from scipy import signal

STUDY = Path(__file__).resolve().parents[2] / 'docs/sound-study'
RATE = 24000
BANDS = (40, 250, 1000, 3000, 4000, 10000)
INPUT = 'id machine recording author match action start_s end_s compare_to'.split()


def read_audio(folder, row):
    start = float(row['start_s'])
    duration = float(row['end_s']) - start
    # A trimmed excerpt takes precedence over a complete local video.
    source = folder / (row['id'] + '.wav')
    if source.exists():
        start = 0
    else:
        source = folder / (row['recording'] + '.mp4')
    raw = subprocess.check_output([
        'ffmpeg', '-nostdin', '-v', 'error', '-ss', str(start), '-i', str(source),
        '-t', str(duration), '-vn', '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'])
    x = np.frombuffer(raw, dtype='<f4').astype(float)
    if len(x) != round(RATE * duration):
        raise ValueError(f"{row['id']} expected {duration:g} s, got {len(x)/RATE:g} s")
    return x


def db(power):
    return 10 * np.log10(np.maximum(power, 1e-16))


def analyse(x):
    if len(x) < RATE // 2 or not np.isfinite(x).all() or not x.any():
        raise ValueError('Need at least half a second of finite, non-silent audio')
    if len(x) % (RATE // 100):
        raise ValueError('Choose an interval in whole 10 ms frames')
    f, psd = signal.welch(x, RATE, window='hann', nperseg=RATE//2, noverlap=RATE//4)
    power = psd * (f[1] - f[0])
    # Exclude room rumble and the top of the codec passband from the preview.
    keep = (f >= BANDS[0]) & (f < BANDS[-1])
    peaks = signal.find_peaks(power, distance=7)[0]
    peaks = peaks[keep[peaks]]
    peaks = peaks[np.argsort(-power[peaks])[:8]]
    total = power[keep].sum()
    if total <= 0:
        raise ValueError('No power in the comparison band')
    level = db(np.mean(x*x))
    frames = x.reshape(-1, RATE//100)
    envelope = db(np.mean(frames**2, axis=1))
    values = {'rms_dbfs': round(level, 2),
              'spread_db': round(np.percentile(envelope, 90) - np.percentile(envelope, 10), 2),
              'peaks_hz': ' '.join(str(int(i)) for i in f[peaks]),
              'peaks_db_rel': ' '.join(f'{db(power[i-1:i+2].sum()/total):.1f}' for i in peaks)}
    for lo, hi in zip(BANDS, BANDS[1:]):
        values[f'band_{lo}_{hi}_dbfs'] = round(db(power[(f >= lo) & (f < hi)].sum()), 2)

    # Pulse frequency is distinct from the audible carrier frequency.
    # Report only on sustained windows. A maximum alone needn't indicate a rhythm.
    values['mod_hz'] = values['mod_fraction'] = ''
    if len(x) >= 4*RATE:
        band = signal.butter(3, [80, 600], btype='bandpass', fs=RATE, output='sos')
        low = signal.sosfiltfilt(band, x)
        rms = np.sqrt(np.mean(low.reshape(-1, RATE//1000)**2, axis=1))
        freq, density = signal.welch(rms, fs=1000, window='hann', nperseg=4000)
        mask = (freq >= 4) & (freq <= 100)
        if density[mask].sum() > 0:
            i = np.argmax(density * mask)
            values['mod_hz'] = freq[i]
            local = mask & (abs(freq-freq[i]) <= .25)
            values['mod_fraction'] = round(density[local].sum() / density[mask].sum(), 3)

    # These summaries contain neither the waveform nor phase. The page uses
    # seeded random phases and crossfades successive independent noise frames.
    rel = db(power[keep] / total)
    bins = np.clip(np.rint(-2*rel), 0, 255).astype('uint8')
    shape = {'bins': base64.b64encode(bins).decode('ascii'),
             'envelope': np.rint(envelope - level).astype(int).tolist()}
    return values, shape


def run(folder, output):
    with (STUDY / 'measurements.csv').open(encoding='utf8') as src:
        rows = [{key: r[key] for key in INPUT} for r in csv.DictReader(src)]
    index = {}
    profiles = []
    for row in rows:
        if row['id'] in index:
            raise ValueError('Duplicate id ' + row['id'])
        values, shape = analyse(read_audio(folder, row))
        row.update(values)
        row['change_db'] = ''
        if row['compare_to']:
            ref = index[row['compare_to']]
            if ref['recording'] != row['recording']:
                raise ValueError('Levels from different takes cannot be compared')
            row['change_db'] = round(row['rms_dbfs'] - ref['rms_dbfs'], 2)
        index[row['id']] = row
        profiles.append({**row, **shape})
    page = (STUDY / 'index.html').read_text(encoding='utf8')
    start = '<script type="application/json" id="measurements">'
    before, data = page.split(start)
    after = data.split('</script>', 1)[1]
    # Keep one line per observation so a change to one window has a small diff.
    entries = (json.dumps(p, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
               for p in profiles)
    payload = '[\n' + ',\n'.join(entries).replace('<', r'\u003c') + '\n]'
    output.mkdir(parents=True, exist_ok=True)
    (output / 'index.html').write_text(before + start + payload + '</script>' + after, encoding='utf8')
    with (output / 'measurements.csv').open('w', newline='', encoding='utf8') as dest:
        writer = csv.DictWriter(dest, fieldnames=list(rows[0]), lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('media', type=Path, help='Folder with <recording>.mp4 or <id>.wav files')
    parser.add_argument('--output', type=Path, required=True, help='Folder for index.html and measurements.csv')
    options = parser.parse_args()
    run(options.media, options.output)
