"""Heuristic secret check. Never print matches or file contents."""
import re
import subprocess
import sys
from pathlib import Path

PATTERN = re.compile(
    rb"(?:sk-(?:proj-)?|gsk_|ghp_|github_pat_)[A-Za-z0-9_-]{25,}|AKIA[A-Z0-9]{16}|"
    rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|"
    rb"postgres(?:ql)?(?:\+psycopg)?://[^:\s/]+:[^@\s]{8,}@(?!127\.0\.0\.1|localhost)"
)


def scan_files(roots):
    count = hits = 0
    for root in roots:
        for file in Path(root).rglob("*"):
            if not file.is_file() or file.is_symlink() or set(file.parts) & {"node_modules", ".next", ".git", "__pycache__", ".pytest_cache", ".venv"}:
                continue
            if file.suffix not in {".ts", ".tsx", ".py", ".html", ".js", ".mjs", ".md", ".yaml", ".yml", ".toml", ".example", ".json"}:
                continue
            count += 1
            hits += bool(PATTERN.search(file.read_bytes()))
    print(f"Checked {count} files. Files needing private review: {hits}")
    return hits


if __name__ == "__main__":
    hits = scan_files(sys.argv[1:] or ["src", "frontend-next", "configs", "tests", "docs", ".github", "scripts"])
    if not sys.argv[1:]:
        proc = subprocess.Popen(["git", "log", "--all", "-p", "--format=", "--no-ext-diff"], stdout=subprocess.PIPE)
        matches = sum(bool(PATTERN.search(line)) for line in proc.stdout if line.startswith(b"+"))
        if proc.wait():
            sys.exit("Cannot inspect repository history")
        print(f"History lines needing private review: {matches}")
        hits += matches
    sys.exit(int(hits > 0))
