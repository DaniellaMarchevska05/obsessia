from datetime import date

import pytest

from scripts.check_dependency_audit import assess


def test_dependency_exception_does_not_hide_new_or_fixable_vulnerabilities():
    report = {
        "dependencies": [
            {
                "name": "fixture",
                "version": "1.0",
                "vulns": [
                    {"id": "known", "fix_versions": []},
                    {"id": "new", "fix_versions": []},
                    {"id": "patched", "fix_versions": ["1.1"]},
                ],
            }
        ]
    }
    exceptions = [
        {
            "package": "fixture",
            "version": "1.0",
            "ids": ["known", "patched"],
            "expires": "2027-01-14",
        }
    ]
    failures, accepted = assess(report, exceptions, date(2026, 12, 14))
    assert accepted == ["fixture 1.0: known"]
    assert failures == ["fixture 1.0: new", "fixture 1.0: patched"]
    assert len(assess(report, exceptions, date(2027, 1, 15))[0]) == 3
    report["dependencies"][0]["version"] = "1.1"
    assert len(assess(report, exceptions, date(2026, 12, 14))[0]) == 3


@pytest.mark.parametrize("report", [{}, {"dependencies": []}, {"dependencies": None}])
def test_missing_audit_inventory_fails_closed(report):
    with pytest.raises(ValueError):
        assess(report, [], date.today())


def test_unaudited_package_is_not_a_clean_scan():
    report = {"dependencies": [{"name": "fixture", "skip_reason": "not found"}]}
    assert assess(report, [], date.today())[0] == ["Unaudited package: fixture"]
