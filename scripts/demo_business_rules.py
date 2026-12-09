
import json
import time

from decisioniq.ingestion import DataLoader

from decisioniq.utils.config import (
    PROJECT_ROOT,
    load_industry_config
)

from decisioniq.validation import (
    BusinessRuleEngine,
    load_business_rules
)


DATASETS = {

    "manufacturing":
        "data/external/manufacturing/ai4i2020.csv",

    "retail":
        "data/external/retail/online_retail_II.xlsx",

    "banking":
        "data/external/banking/bank-full.csv"
}


def main():

    report_dir = (
        PROJECT_ROOT
        / "reports"
        / "validation"
    )

    report_dir.mkdir(
        parents=True,
        exist_ok=True
    )

    print("=" * 65)
    print("DECISIONIQ BUSINESS RULE INTELLIGENCE")
    print("=" * 65)

    for industry, path in DATASETS.items():

        print(f"\nINDUSTRY: {industry.upper()}")
        print("-" * 55)

        config = load_industry_config(
            industry
        )

        rule_set = load_business_rules(
            industry
        )

        df, metadata = DataLoader(config).load(
            PROJECT_ROOT / path
        )

        start = time.perf_counter()

        result = BusinessRuleEngine(
            rule_set
        ).validate(df)

        result["execution_seconds"] = round(
            time.perf_counter() - start,
            6
        )

        result["source"] = {
            "file_name": metadata.file_name,
            "file_hash": metadata.file_hash
        }

        summary = result["summary"]

        print("Records:", f"{len(df):,}")

        print(
            "Status:",
            result["status"].upper()
        )

        print(
            "Configured rules:",
            summary["configured_rules"]
        )

        print(
            "Rule outcomes:",
            summary["rule_status_counts"]
        )

        print(
            "Affected records:",
            f"{summary['affected_rows']:,}"
        )

        print(
            "Execution seconds:",
            result["execution_seconds"]
        )

        for issue in result["issues"]:

            print(
                f"\n[{issue['severity'].upper()}] "
                f"{issue['rule_id']} - "
                f"{issue['name']}"
            )

            print(
                "Affected:",
                issue["affected_rows"]
            )

            print(
                "Business impact:",
                issue["business_impact"]
            )

        output = (
            report_dir
            / f"{industry}_business_rules.json"
        )

        output.write_text(
            json.dumps(
                result,
                indent=4,
                ensure_ascii=False,
                allow_nan=False
            ),
            encoding="utf-8"
        )

        print("\nReport saved:", output)

    print("\nBusiness rule validation completed.")


if __name__ == "__main__":
    main()
