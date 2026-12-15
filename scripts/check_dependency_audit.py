"""Fail on new, fixable, expired or changed-version dependency advisories."""

import json
import sys
from datetime import date
from pathlib import Path


def assess(report: dict, exceptions: list[dict], today: date) -> tuple[list[str], list[str]]:
    dependencies = report.get("dependencies")
    if not isinstance(dependencies, list) or not dependencies:
        raise ValueError("Dependency audit did not return a package inventory")
    failures, accepted = [], []
    for package in dependencies:
        if "skip_reason" in package:
            failures.append(f"Unaudited package: {package['name']}")
        for vulnerability in package.get("vulns", []):
            label = f"{package['name']} {package['version']}: {vulnerability['id']}"
            exception = next(
                (
                    entry
                    for entry in exceptions
                    if entry["package"] == package["name"]
                    and entry["version"] == package["version"]
                    and vulnerability["id"] in entry["ids"]
                    and date.fromisoformat(entry["expires"]) >= today
                ),
                None,
            )
            if exception and not vulnerability.get("fix_versions"):
                accepted.append(label)
            else:
                failures.append(label)
    return failures, accepted


def main() -> int:
    root = Path(__file__).resolve().parents[1]
    report = json.loads(Path(sys.argv[1]).read_text())
    exceptions = json.loads((root / "security/dependency-exceptions.json").read_text())
    failures, accepted = assess(report, exceptions, date.today())
    for finding in accepted:
        print(f"::warning::Unpatched, time-limited dependency exception: {finding}")
    for finding in failures:
        print(f"::error::Dependency vulnerability requires review: {finding}")
    print(
        f"Dependency audit: {len(failures)} blocking, {len(accepted)} documented unpatched advisories"
    )
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())
