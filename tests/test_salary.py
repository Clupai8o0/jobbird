from __future__ import annotations

from jobbird.ranker import extract_salary


def test_salary_k_range():
    assert extract_salary("Salary: $65k – $85k per annum") == "$65k – $85k"


def test_salary_k_single():
    assert extract_salary("Pay: $70k") == "$70k"


def test_salary_full_range():
    assert extract_salary("$65,000 - $85,000 including super") == "$65k – $85k"


def test_salary_full_single():
    assert extract_salary("We offer $72,000") == "$72k"


def test_salary_bare_k_pa():
    assert extract_salary("75k - 90k per year") == "$75k – $90k"


def test_salary_bare_k_single_pa():
    assert extract_salary("80k p.a.") == "$80k p.a."


def test_salary_competitive():
    assert extract_salary("Competitive salary for the right candidate") == "Competitive"


def test_salary_none():
    assert extract_salary("Great team and flexible hours") == ""


def test_salary_attached_to_role(tmp_path):
    """End-to-end: salary_label set on JobPosting after rank()."""
    from datetime import date
    from jobbird.models import JobPosting, SourceName
    from jobbird.ranker import rank

    role = JobPosting(
        title="Graduate Software Engineer",
        company="Xero",
        location="Melbourne VIC",
        snippet="We offer $70k – $90k pa and 485 visa support.",
        url="https://example.com/job/1",
        source=SourceName.employer_pages,
    )
    ranked = rank([role], target_employers={"xero"}, today=date(2026, 5, 15))
    assert ranked[0].salary_label == "$70k – $90k"
