"""Bound untrusted pattern complexity with RE2's linear-time matcher."""
from functools import lru_cache

import re2


@lru_cache(maxsize=64)
def compile_pattern(pattern: str, insensitive: bool = False):
    if len(pattern) > 256:
        raise ValueError("Pattern exceeds 256 characters.")
    opts = re2.Options()
    opts.log_errors = False
    opts.max_mem = 1024 * 1024
    opts.case_sensitive = not insensitive
    try:
        return re2.compile(pattern, options=opts)
    except re2.error:
        raise ValueError("Invalid regex: use RE2-compatible syntax.") from None
