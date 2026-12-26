"""Check horizontal head motion in the two P1P speed-mode excerpts."""
import argparse
from pathlib import Path

import cv2
import numpy as np


def track(path, reference_s, x, y, start_s, end_s):
    """Track the centre of the toolhead cover relative to a stationary camera."""
    video = cv2.VideoCapture(str(path))
    if not video.isOpened() or abs(video.get(cv2.CAP_PROP_FPS) - 30) > .01:
        raise ValueError(f'{path} must be a 30 fps video')

    def frame():
        ok, image = video.read()
        if not ok or image.shape[:2] != (360, 640):
            raise ValueError('Expected a 640 × 360 reference frame')
        return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)

    def half(image):
        return cv2.resize(image, None, fx=.5, fy=.5)

    video.set(cv2.CAP_PROP_POS_FRAMES, reference_s * 30)
    template = half(frame()[y-43:y+43, x-42:x+42])
    times = np.arange(round(30*start_s), round(30*end_s)+1) / 30
    video.set(cv2.CAP_PROP_POS_FRAMES, round(30*start_s))
    positions = []
    for _ in times:
        search = half(frame()[:150, x-110:x+110])
        correlation = cv2.matchTemplate(search, template, cv2.TM_CCOEFF_NORMED)
        left = cv2.minMaxLoc(correlation)[3][0]
        positions.append(x - 110 + 42 + 2*left)
    video.release()
    return times, positions


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('media', type=Path)
    folder = parser.parse_args().media
    ta, xa = track(folder / '8IKXk-bwgtw.mp4', 620, 204, 74, 475.8, 478.6)
    tb, xb = track(folder / 'hnCMtpDG2DE.mp4', 696, 295, 67, 474.76, 476.87)
    # Selected by inspecting the two paths. Interpolate the faster pass to
    # the same fraction of the path. Correlation only describes similarity.
    mapped = np.interp(474.79 + (ta - 475.8)*2.04/2.8, tb, xb)
    print(f'Horizontal motion correlation: {np.corrcoef(xa, mapped)[0, 1]:.4f}')
