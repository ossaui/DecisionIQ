"""Heuristic checks. Emit counts only, never matches, content or locations."""
from collections import Counter
from pathlib import Path
import re
import subprocess
import sys

PATTERN = re.compile(
    rb"(?<![a-zA-Z0-9])(?:sk-(?:proj-)?|gsk_|ghp_|github_pat_)[A-Za-z0-9_-]{25,}|"
    rb"(?<![a-zA-Z0-9])AKIA[A-Z0-9]{16}(?![a-zA-Z0-9])|"
    rb"postgres(?:ql)?(?:\+psycopg)?://(?!USER:PASSWORD@)[^:\s/]+:[^@\s]{8,}@"
    rb"(?!127\.0\.0\.1|localhost)"
)
PEM = re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----")
DATA = re.compile(rb"[A-Za-z0-9+/]{28,}={0,2}")


def history_lines(stream):
    """Summarize possible source types without printing any Git patch or path."""
    location = "unclassified"
    for line in stream:
        if line.startswith(b"+++ "):
            lower = line.lower()
            if b"node_modules/" in lower or b"site-packages/" in lower or b"vendor/" in lower:
                location = "vendored dependency"
            elif b"test" in lower or b"fixture" in lower:
                location = "test or fixture"
            elif lower.endswith((b".pem\n", b".key\n")):
                location = "key file"
            elif lower.endswith((b".js\n", b".map\n")):
                location = "JS or bundle"
            else:
                location = "other"
        elif line.startswith(b"+"):
            if PEM.search(line):
                print("PEM context:", location, "standalone" if PEM.fullmatch(line[1:].strip()) else "embedded",
                      "paired" if b"-----END " in line else "no inline end")
            yield line[1:]


def scan(lines):
    counts = Counter()
    pending = False
    for line in lines:
        if pending:
            counts["key material" if DATA.search(line) else "marker only"] += 1
            pending = False
        if PATTERN.search(line):
            counts["credential pattern"] += 1
        marker = PEM.search(line)
        if marker:
            tail = line[marker.end():]
            if DATA.search(tail) or b"-----END " in tail:
                counts["key material"] += 1
            elif tail.strip() in (b"", b"\\n"):
                pending = True
            else:
                counts["marker only"] += 1
    if pending:
        counts["marker only"] += 1
    return counts


def check_files(roots):
    counts = Counter()
    for root in roots:
        for file in Path(root).rglob("*"):
            if not file.is_file() or file.is_symlink() or set(file.parts) & {
                "node_modules", ".next", ".git", "__pycache__", ".pytest_cache", ".venv"
            }:
                continue
            if file.suffix not in {".ts", ".tsx", ".py", ".html", ".js", ".mjs", ".md", ".yaml", ".yml",
                                   ".toml", ".example", ".json", ".pem", ".key", ".env", ".txt"} and file.name != "Dockerfile":
                continue
            with file.open("rb") as source:
                counts.update(scan(source))
    return counts


if __name__ == "__main__":
    counts = check_files(sys.argv[1:] or ["."])
    print("Workspace categories:", dict(counts))
    if not sys.argv[1:]:
        proc = subprocess.Popen(["git", "log", "--all", "-p", "--format=", "--no-ext-diff"], stdout=subprocess.PIPE)
        history = scan(history_lines(proc.stdout))
        if proc.wait():
            sys.exit("Cannot inspect repository history")
        print("History categories:", dict(history))
        counts.update(history)
    # A PEM label alone (e.g. in a parser) contains no key bytes.
    sys.exit(int(bool(counts["key material"] or counts["credential pattern"])))
