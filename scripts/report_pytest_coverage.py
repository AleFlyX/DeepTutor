"""Record comparable pytest case coverage in the CI job log."""

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path

from defusedxml import ElementTree


def digest(rows):
    data = json.dumps(sorted(rows), separators=(",", ":"))
    return hashlib.sha256(data.encode("utf-8")).hexdigest()


def read_coverage(path):
    root = ElementTree.parse(path).getroot()
    suites = list(root.iter("testsuite"))
    if not suites:
        raise ValueError("pytest report contains no test suites")
    cases = []
    counts = Counter()
    for case in root.iter("testcase"):
        outcomes = tuple(
            sorted(
                (entry.tag, entry.get("type", ""), entry.get("message", ""))
                for entry in case
                if entry.tag in {"skipped", "failure", "error"}
            )
        )
        cases.append((case.get("classname", ""), case.attrib["name"], outcomes))
        counts.update({status for status, _, _ in outcomes} or {"passed"})

    if not cases:
        raise ValueError("pytest report contains no case results")
    return {
        "schema": 1,
        "cases": len(cases),
        "junit_tests": sum(int(suite.attrib["tests"]) for suite in suites),
        "outcomes": dict(counts),
        "case_sha256": digest(case[:2] for case in cases),
        "case_outcome_sha256": digest(cases),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    args = parser.parse_args()
    print("pytest coverage: " + json.dumps(read_coverage(args.report), sort_keys=True))


if __name__ == "__main__":
    main()
