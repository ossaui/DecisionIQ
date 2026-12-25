"""Heuristic secret check. Never print matches or file contents."""
import re
from collections import Counter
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
        categories = Counter()
        for line in proc.stdout:
            if not line.startswith(b"+"):
                continue
            match = PATTERN.search(line)
            if match:
                value = match.group()
                kind = next((label for prefix, label in (
                    (b"postgres", "database URI"), (b"AKIA", "AWS identifier"),
                    (b"-----", "private key marker"), (b"sk-", "provider token"),
                    (b"gsk_", "Groq token"), (b"gh", "source control token")
                ) if value.startswith(prefix)), "other")
                if kind == "database URI" and b"USER:PASSWORD@" in value:
                    kind = "documented database placeholder"
                if match.start() > 1 and line[match.start()-1:match.start()].isalnum():
                    kind += " embedded in longer word"
                categories[kind] += 1
        matches = sum(categories.values())
        print("Match categories:", dict(categories))
        if proc.wait():
            sys.exit("Cannot inspect repository history")
        print(f"History lines needing private review: {matches}")
        hits += matches
    sys.exit(int(hits > 0))
