# SPDX-License-Identifier: Apache-2.0
"""Run `python3 scripts/probe-process-group-exit.py` to sample macOS group exit.

The probe kills only groups it creates; it does not launch or measure Codex.
"""

import collections
import os
import signal

results = collections.Counter()
for _ in range(50):
    read_fd, write_fd = os.pipe()
    child = os.fork()
    if child == 0:
        os.close(read_fd)
        os.setsid()
        os.write(write_fd, b"1")
        os.close(write_fd)
        while True:
            signal.pause()
    os.close(write_fd)
    try:
        if os.read(read_fd, 1) != b"1":
            raise RuntimeError("Child did not create its process group")
        os.killpg(child, signal.SIGKILL)
        try:
            os.killpg(child, signal.SIGCONT)
            results["success"] += 1
        except OSError as error:
            results[f"errno {error.errno}"] += 1
    finally:
        os.close(read_fd)
        try:
            os.kill(child, signal.SIGKILL)
        except ProcessLookupError:
            pass
        os.waitpid(child, 0)
print(dict(results))
