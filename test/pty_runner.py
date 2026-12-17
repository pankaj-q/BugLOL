#!/usr/bin/env python3
"""Run a command inside a pseudo-terminal and print its merged output.

Used by tests so the child sees a real TTY (isTTY, columns/rows) without
needing a real terminal. Exits with the child's exit code.

Usage: python3 test/pty_runner.py <command> [args...]
"""

import fcntl
import os
import pty
import select
import struct
import subprocess
import sys
import termios


def main() -> int:
    command = sys.argv[1:]
    if not command:
        return 2
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 80, 0, 0))
    proc = subprocess.Popen(command, stdin=slave, stdout=slave, stderr=slave, close_fds=True)
    os.close(slave)

    output = bytearray()
    while True:
        try:
            ready, _, _ = select.select([master], [], [], 0.1)
        except OSError:
            break
        if ready:
            try:
                chunk = os.read(master, 65536)
            except OSError:
                break
            if not chunk:
                break
            output.extend(chunk)
        elif proc.poll() is not None:
            try:
                chunk = os.read(master, 65536)
                if chunk:
                    output.extend(chunk)
            except OSError:
                pass
            break

    os.close(master)
    code = proc.wait()
    sys.stdout.buffer.write(bytes(output))
    sys.stdout.buffer.flush()
    return code


if __name__ == "__main__":
    sys.exit(main())
