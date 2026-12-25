"""Allow only dataset analytics. Always execute the regenerated, validated tree."""
from sqlglot import exp, parse
from sqlglot.errors import ErrorLevel

ALLOWED = frozenset("""
select alias from table tablealias column identifier star where group order ordered limit offset
having distinct with cte join and or not paren eq neq gte lte gt lt is null boolean between
in like ilike literal neg add sub div mul mod case if coalesce nullif count sum avg min max
round abs median stddev stddevpop variance sqrt floor ceil length lower upper trim
cast trycast datatype extract var date_trunc timestamptrunc year month day
window partition rownumber rank denserank lag lead subquery union
""".split())


def dataset_sql(sql: str) -> str:
    if len(sql) > 4096:
        raise ValueError
    statements = parse(sql, read="duckdb", error_level=ErrorLevel.RAISE)
    if len(statements) != 1 or not isinstance(statements[0], (exp.Select, exp.Union)):
        raise ValueError
    tree = statements[0]
    names = {cte.alias.lower() for cte in tree.find_all(exp.CTE)}
    if "dataset" in names or any(w.args.get("recursive") for w in tree.find_all(exp.With)):
        raise ValueError
    tables = list(tree.find_all(exp.Table))
    if not any(t.name.lower() == "dataset" for t in tables) or len(tables) > 6:
        raise ValueError
    for table in tables:
        if (not isinstance(table.this, exp.Identifier) or table.db or table.catalog
                or table.name.lower() not in names | {"dataset"}):
            raise ValueError
    for i, node in enumerate(tree.walk()):
        if i > 512 or node.key not in ALLOWED:
            raise ValueError
        if isinstance(node, exp.Var) and node.name.lower() not in {"year", "month", "day", "week", "quarter", "hour"}:
            raise ValueError
    return tree.sql(dialect="duckdb", comments=False, unsupported_level=ErrorLevel.RAISE)
