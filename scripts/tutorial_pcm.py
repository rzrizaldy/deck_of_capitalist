"""Decode audio the same way for editing and cue checks."""

import subprocess
import numpy as np


def samples(path):
    return np.frombuffer(
        subprocess.check_output(
            [
                "ffmpeg",
                "-v",
                "error",
                "-i",
                str(path),
                "-ar",
                "48000",
                "-ac",
                "1",
                "-f",
                "f32le",
                "-",
            ]
        ),
        np.float32,
    )
