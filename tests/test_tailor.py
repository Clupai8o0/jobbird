"""Stage 2 A1: tailored CVs keep to the facts in cv-master.md and the facts note."""

import pytest
import json

from jobbird import __main__ as cli
from jobbird import config, linkedin, llm, tailor
from jobbird.store import Store
from tests.test_core import JOB_ITEM

MASTER = """---
id: x
---

# Sam Example

Melbourne, AU · [sam.dev](https://sam.dev)

## Summary

Student at Deakin (graduating June 2027) building web apps. Seeking internships for November 2026.

## Projects

### Kairos — Scheduling App | [kairos.app](https://kairos.app)
*Next.js · TypeScript · PostgreSQL*

- Rewrote a 1,051-line Python prototype into a Next.js monorepo
- Built a plugin system with Zod-validated I/O and an API

### GovChat — RAG Platform *(GovHack 2025)*
*FastAPI · Python · ChromaDB*

- Won GovHack 2025 with a RAG platform that scrapes *.gov.au sites

## Experience

### President — Deakin Software Engineering Club | Jun 2025 – Present
- Lead ~190+ member club across five committees

## Education

### Bachelor of Computer Science — Deakin University | Jun 2024 – Jun 2027 (expected)
- WAM: ~87

## Awards

- **GovHack 2025 Winner** — GovChat

## Skills

**Languages:** TypeScript · Python · Go (learning)
**Databases:** PostgreSQL · ChromaDB
"""
FACTS = "- Looking for graduate roles starting at the end of 2027."
JOB = {"id": "9", "title": "Graduate Engineer", "company": "Acme", "location": "Sydney",
       "url": "https://www.linkedin.com/jobs/view/9/", "description": "Java, Kubernetes. Send a cover letter."}


def reply(**over) -> str:
    base = {
        "summary": "Computer Science student at Deakin, graduating June 2027, who built Kairos in TypeScript.",
        "sections": ["projects", "experience", "education", "awards", "skills"],
        "projects": [{"key": "P2", "bullets": ["Won GovHack 2025 with a RAG platform in Python"]},
                     {"key": "P1", "bullets": ["Rewrote a 1,051-line Python prototype into Next.js"]}],
        "experience": [{"key": "E1", "bullets": ["Lead a ~190+ member club"]}],
        "skills": {"Languages": ["Python", "TypeScript"], "Databases": ["PostgreSQL"]},
        "changes": ["GovChat first: the job wants Python"],
        "gaps": ["Java", "Kubernetes"],
    }
    return json.dumps({**base, **over})


def test_parse_master_reads_items_meta_and_skills():
    m = tailor.parse_master(MASTER)
    assert m.name == "Sam Example" and m.contact.startswith("Melbourne")
    assert [it.key for it in m.projects] == ["P1", "P2"] and m.experience[0].key == "E1"
    assert m.projects[0].meta == "*Next.js · TypeScript · PostgreSQL*" and len(m.projects[0].bullets) == 2
    assert m.projects[1].name == "GovChat — RAG Platform (GovHack 2025)"
    assert m.skills == {"Languages": ["TypeScript", "Python", "Go (learning)"], "Databases": ["PostgreSQL", "ChromaDB"]}
    assert m.awards == ["**GovHack 2025 Winner** — GovChat"]
    assert tailor.source_summary(m) == "Student at Deakin (graduating June 2027) building web apps."
    assert "*.gov.au" in tailor.plain(m.projects[1].bullets[0])  # a lone * is not italics


def test_check_flags_made_up_numbers_names_tech_and_links():
    src = MASTER + FACTS
    assert tailor.check("Rewrote a 1,051-line prototype in TypeScript for kairos.app", src) == []
    assert tailor.check("Built Deakin's APIs. Python everywhere", src) == []  # possessive, plural, sentence start
    assert tailor.check("Ran 12 services on Kubernetes", src) == ["12", "Kubernetes"]
    assert tailor.check("Wrote java and deployed to example.com", src) == ["java", "example.com"]
    assert tailor.check("Shipped services", src) == []  # a capital at a sentence start alone isn't a name...
    assert tailor.check("Then Shipped services", src) == ["Shipped"]  # ...but mid-sentence it is
    assert tailor.check("Java services", src) == ["Java"]  # known tech words count anywhere
    assert tailor.check("Google intern. Worked with \"Meta\" (Atlassian)", src) == ["Google", "Meta", "Atlassian"]
    assert tailor.check("Developed and rebuilt apps. Created a plugin", src) == []  # plain CV verbs are fine


def test_read_reply_survives_wrong_types_and_strips_links():
    m = tailor.parse_master(MASTER)
    draft, _ = tailor.read_reply(json.dumps({"summary": "See [kairos.app](evil)", "sections": 5, "changes": "one",
                                             "projects": [{"key": "P1", "bullets": "Built it"}, {"key": "P2"}]}), m)
    assert draft.summary == "See kairos.app" and draft.changes == [] and draft.sections == list(tailor.SECTIONS)
    assert draft.projects[0][1] == [tailor.plain(b) for b in m.projects[0].bullets]  # not one bullet per letter
    assert 'href="a&quot;' in tailor.inline('[x](a"onmouseover=y)')


def test_pdf_gives_up_quietly_on_a_bad_chrome(tmp_path, monkeypatch):
    monkeypatch.setenv("JOBBIRD_CHROME", str(tmp_path))  # a folder, not a program
    monkeypatch.setattr(tailor, "CHROME_PATHS", ())
    monkeypatch.setattr(tailor.shutil, "which", lambda name: None)
    assert tailor.find_chrome() is None
    monkeypatch.setattr(tailor, "find_chrome", lambda: "/bin/sh")
    monkeypatch.setattr(tailor.subprocess, "run", lambda *a, **k: (_ for _ in ()).throw(OSError("nope")))
    page = tmp_path / "x.html"
    page.write_text("<p>x</p>")
    assert tailor.to_pdf(page, tmp_path / "x.pdf") is False


def test_tailor_asks_again_when_the_first_draft_breaks_the_rules():
    bad = reply(projects=[{"key": "P1", "bullets": ["Ran Kubernetes for 12 teams"]}, {"key": "P9", "bullets": ["x"]}],
                skills={"Languages": ["Java", "Python"]})
    prompts, replies = [], iter([bad, reply()])

    def ask(system, prompt):
        prompts.append(prompt)
        return next(replies)

    draft = tailor.tailor(JOB, MASTER, FACTS, ask)
    assert draft.attempts == 2 and not draft.removed
    assert any("Kubernetes" in p for p in draft.first_problems)
    assert any("'P9'" in p for p in draft.first_problems) and any("'Java'" in p for p in draft.first_problems)
    assert "broke the rules" in prompts[1] and "Kubernetes" in prompts[1]
    assert [it.key for it, _ in draft.projects] == ["P2", "P1"]


def test_tailor_takes_out_what_is_still_untrue_after_two_tries():
    bad = reply(summary="Kubernetes expert with 9 years", projects=[{"key": "P1", "bullets": ["Ran Kubernetes", "Built a plugin system"]}])
    draft = tailor.tailor(JOB, MASTER, FACTS, lambda s, p: bad)
    assert draft.attempts == 2
    assert draft.summary == "Student at Deakin (graduating June 2027) building web apps."
    assert draft.projects[0][1] == ["Built a plugin system"]
    assert any("Ran Kubernetes" in r for r in draft.removed)


def test_tailor_gives_up_without_json():
    try:
        tailor.tailor(JOB, MASTER, FACTS, lambda s, p: "sorry")
    except tailor.TailorError:
        return
    raise AssertionError("expected TailorError")


def test_rendered_cv_copies_headings_dates_and_skills_from_the_source():
    draft = tailor.tailor(JOB, MASTER, FACTS, lambda s, p: reply(skills={"Languages": ["python", "Go (learning)"]}))
    md, page = tailor.to_markdown(draft), tailor.to_html(draft)
    assert "### President — Deakin Software Engineering Club | Jun 2025 – Present" in md
    assert "Jun 2024 – Jun 2027 (expected)" in page and '<a href="https://kairos.app">kairos.app</a>' in page
    assert "**Languages:** Python · Go (learning)" in md and "ChromaDB" not in md.split("## Skills")[1]
    assert md.index("### GovChat") < md.index("### Kairos")
    text = tailor.report(draft, JOB, "m")
    assert "cover letter" in text and "Java" in text and "Left out" not in text


def test_cv_command_writes_files(tmp_path, monkeypatch):
    cfg = config.load()
    cv = tmp_path / "cv.md"
    cv.write_text(MASTER)
    cfg.profile_path, cfg.facts_path, cfg.db_path = cv, tmp_path / "facts.md", tmp_path / "j.db"
    store = Store(cfg.db_path)
    store.upsert_jobs([linkedin.parse_job({**JOB_ITEM, "id": "9"})])
    monkeypatch.setattr(cli.config, "load", lambda: cfg)
    used = []
    monkeypatch.setattr(llm, "complete", lambda system, prompt, prefs, *a, **k: used.append(prefs.model) or reply())
    monkeypatch.setattr(tailor, "find_chrome", lambda: None)
    assert cli.main(["cv", "9"]) == 0
    assert used == [cfg.cv.model] and cfg.cv.model != cfg.llm.model  # CVs use [cv], ranking keeps [llm]
    out = tmp_path / "cvs"
    assert sorted(p.name for p in out.iterdir()) == ["9-" + tailor.slug(store.get("9")["company"]) + s
                                                     for s in ("-report.md", ".html", ".md")]
    assert cli.main(["cv", "nope"]) == 1


def test_claims_cant_move_between_items_or_come_from_stale_or_learning_lines():
    m = tailor.parse_master(MASTER)

    def problems(**over):
        draft, _ = tailor.read_reply(reply(**over), m)
        return tailor.find_problems(draft, FACTS)

    assert problems() == []
    moved = problems(projects=[{"key": "P1", "bullets": ["Won GovHack 2025 with a RAG platform", "Lead a club of 2025 members"]}])
    assert len(moved) == 2 and all(p.startswith("P1") for p in moved)  # GovHack and 2025 belong to GovChat
    assert problems(summary="Strong Go experience.") and not problems(summary="Currently learning Go.")
    assert "November" in problems(summary="Seeking internships for November 2026.")[0]  # stale line, facts win
    assert problems(experience=[{"key": "E1", "bullets": ["Lead a team of five committees daily"]}])


def test_check_flags_links_claim_words_and_number_words():
    src = MASTER + FACTS
    assert tailor.check("Built https://kairos.app/login", src) == ["https://kairos.app/login"]
    assert tailor.check("Built https://kairos.app/ and sam.dev", src) == []
    assert tailor.check("Founded a platform used daily by stakeholders", src) == ["daily", "stakeholders"]
    assert tailor.check("Three years of backend work. Built and tested", src) == ["Three", "tested"]
    assert tailor.check("Built with React", "Kairos reacts fast") == ["React"]
    assert tailor.check("Wrote css", "Wrote C") == ["css"]
    assert tailor.check("Shipped four phases", "Shipped 4 phases") == []  # a number word for a number the source has


def test_a_learning_skill_stays_learning_in_the_summary_even_when_a_project_uses_it():
    m = tailor.parse_master(MASTER.replace("- Lead ~190+", "- Wrote a Go load balancer\n- Lead ~190+"))
    src = tailor.sources(m, FACTS)
    assert tailor.check_summary("Builds apps in TypeScript and Go.", src) == ["Go"]
    assert tailor.check_summary("Builds apps in TypeScript. Learning Go.", src) == []
    assert tailor.check("Wrote a Go load balancer", src.items["E1"]) == []  # true in the item that has it


def test_second_review_holes_are_closed():
    m = tailor.parse_master(MASTER)
    src = tailor.sources(m, FACTS)
    assert tailor.check_summary("Builds machine learning apps in Go.", src) == ["Go"]  # "learning" is not about Go
    assert tailor.check_summary("Currently learning the basics of Go.", src) == []
    native = tailor.parse_master(MASTER.replace("Go (learning)", "React Native (learning)")
                                 .replace("- Lead ~190+", "- Built a React Native plugin\n- Lead ~190+"))
    assert tailor.check_summary("Built React Native apps.", tailor.sources(native, FACTS)) == ["React Native"]
    assert tailor.check("Built tooling for enterprises", "Built tooling") == ["enterprises"]
    assert tailor.check("Managed a team", "Managed teams") == []
    one_line = tailor.parse_master(MASTER.replace(
        "Student at Deakin (graduating June 2027) building web apps. Seeking", "Seeking"))
    assert "November" in tailor.check_summary("Seeking internships for November 2026.", tailor.sources(one_line, FACTS))
    assert tailor.check("Built https://kairos.app/ and kairos.app", MASTER) == []
    assert tailor.check("Built github.com/sam/", "Built github.com/sam/project") == ["github.com/sam"]


def test_third_review_holes_are_closed():
    assert tailor.check("Wrote css", "CS student") == ["css"]
    assert tailor.check("Led teams", "Led a team") == []
    ml = tailor.parse_master(MASTER.replace("**Databases:**", "**Machine Learning:** PyTorch · scikit-learn\n**Databases:**"))
    src = tailor.sources(ml, FACTS)
    assert src.learning == ["Go (learning)"]
    assert tailor.check_summary("Built models in PyTorch with scikit-learn.", src) == []
    for said in ("Learned Go.", "A learner of Go.", "Ships machine learning Go services."):
        assert tailor.check_summary(said, src) == ["Go"], said
    assert tailor.check_summary("Learning to build with Go.", src) == []
    group = tailor.parse_master(MASTER.replace("Go (learning)", "Go") + "**Currently learning:** Rust\n")
    assert tailor.sources(group, FACTS).learning == ["Rust"]


def test_fourth_review_holes_are_closed():
    m = tailor.parse_master(MASTER)
    src = tailor.sources(m, FACTS)
    for said in ("Ships machine-learning Go services.", "Ships machine  learning Go services.",
                 "Learning Go, and built Go services."):
        assert tailor.check_summary(said, src) == ["Go"], said
    assert tailor.check_summary("Learning Go and TypeScript.", src) == []
    assert tailor.check_summary("Learning Go, plus Kubernetes.", src) == ["Kubernetes"]  # the rest is still checked
    rust = tailor.sources(tailor.parse_master(MASTER.replace("Go (learning)", "Rust (learning)")), FACTS)
    assert tailor.check_summary("Builds tools in rust.", rust) == ["rust"]
    assert tailor.check_summary("Builds web apps that go live in TypeScript.", src) == []  # the verb isn't the skill
    native = tailor.sources(tailor.parse_master(MASTER.replace("Go (learning)", "React Native (learning)")), FACTS)
    assert tailor.check_summary("Built React apps.", native) == ["React"]  # not evidence for React
    both = tailor.sources(tailor.parse_master(MASTER.replace("Go (learning)", "Go") + "**Currently learning:** React · React Native\n"), FACTS)
    assert both.learning == ["React", "React Native"]
    assert tailor.check_summary("Built web apps with React Native (learning).", both) == []
    loud = tailor.parse_master(MASTER.replace("building web apps.", "building web apps!"))
    assert tailor.source_summary(loud) == "Student at Deakin (graduating June 2027) building web apps!"
    kept = tailor.parse_master(MASTER.replace(" Seeking internships for November 2026.", ""))
    assert tailor.source_summary(kept) == "Student at Deakin (graduating June 2027) building web apps."


def test_fifth_review_holes_are_closed():
    src = tailor.sources(tailor.parse_master(MASTER), FACTS)
    for said in ("Learning Go, and building Go services.", "Learning Go and using Go.", "Uses Go (learning curve)."):
        assert tailor.check_summary(said, src) == ["Go"], said
    for said in ("Learning Go.", "Learning to build with Go.", "Learning TypeScript and Go.", "Learning Python, Go."):
        assert tailor.check_summary(said, src) == [], said
    for marker in ("currently learning", "still learning"):
        src = tailor.sources(tailor.parse_master(MASTER.replace("Go (learning)", f"Go ({marker})")), FACTS)
        assert src.learning == [f"Go ({marker})"]
        assert tailor.check_summary(f"Builds web apps in Go ({marker}).", src) == [], marker


NOTED = (MASTER
         .replace("# Sam Example\n", "# Sam Example\n\n> Source of truth for tailored CVs (jobbird reads this file).\n"
                  "> **NDA:** keep the contract entry generic.\n")
         .replace("- WAM: ~87", "- WAM: ~87\n- SIT314 project: fleet backend. Load tests up to 3,000 ride requests/s. "
                  "Repo `sam/fleet` is PRIVATE: don't link it. Source: `~/Documents/uni/report.tex`")
         .replace("- Lead ~190+ member club across five committees",
                  "- Lead ~190+ member club across five committees\n"
                  "- Handover security audit: 212 findings (Sam, 25 Oct 2026: keep this off the resume, it reads oddly)\n"
                  "- Ran a hackathon (Sam, 24 Oct 2026: confirmed)"))


def test_owner_notes_in_the_master_never_reach_the_cv():
    m = tailor.parse_master(NOTED)
    assert m.contact == "Melbourne, AU · [sam.dev](https://sam.dev)"
    assert m.education[0].bullets == ["WAM: ~87", "SIT314 project: fleet backend. Load tests up to 3,000 ride requests/s."]
    assert m.experience[0].bullets == ["Lead ~190+ member club across five committees", "Ran a hackathon"]
    assert tailor.leaks(tailor.source_block(m)) == []
    draft = tailor.tailor(JOB, NOTED, FACTS, lambda system, prompt: reply())
    md = tailor.to_markdown(draft)
    assert "Source of truth" not in md and "PRIVATE" not in md and "~/" not in md and "Melbourne, AU" in md
    assert "audit" not in tailor.build_prompt(JOB, m, FACTS)


def test_a_cv_with_a_note_left_in_it_is_refused(monkeypatch):
    monkeypatch.setattr(tailor, "strip_notes", lambda text: text)  # a note the parser missed, in copied education
    with pytest.raises(tailor.TailorError, match="note meant only for you"):
        tailor.tailor(JOB, NOTED, FACTS, lambda system, prompt: reply())
    assert tailor.leaks("> a note\nRepo is private: don't link it.\nSee ~/x. Fine line.") == [
        "> a note", "Repo is private: don't link it.", "See ~/x."]


def test_note_rules_follow_markdown_and_spare_real_cv_text():
    lazy = tailor.parse_master(MASTER.replace("# Sam Example\n", "# Sam Example\n> Source of truth.\nOwner-only line.\n"))
    assert lazy.contact == "Melbourne, AU · [sam.dev](https://sam.dev)"
    kept = tailor.parse_master(MASTER.replace("- WAM: ~87", "- Worked with PRIVATE-sector clients. Source: open-source work\n"
                                              "- Talk (Sam, 2025 conference)\n- Ran a demo. Internal note: redo it"))
    assert kept.education[0].bullets == ["Worked with PRIVATE-sector clients. Source: open-source work",
                                         "Talk (Sam, 2025 conference)", "Ran a demo."]
    heading = tailor.parse_master(MASTER.replace("### Kairos — Scheduling App", "### Kairos (Sam, 1 Oct 2026: rename)"))
    with pytest.raises(tailor.TailorError, match="note meant only for you"):
        tailor.tailor(JOB, MASTER.replace("### Kairos — Scheduling App", "### Kairos (Sam, 1 Oct 2026: rename)"), FACTS,
                      lambda system, prompt: reply())
    assert heading.projects[0].heading.startswith("Kairos (Sam")  # headings are never edited, only refused


def test_save_cuts_education_lines_from_the_end_until_one_page(tmp_path, monkeypatch):
    m = NOTED.replace("report.tex`", "report.tex`\n- Relevant units: SIT221")
    draft = tailor.tailor(JOB, m, FACTS, lambda system, prompt: reply())
    printed = []
    monkeypatch.setattr(tailor, "to_pdf", lambda html_path, pdf: printed.append(html_path.read_text()) or True)
    monkeypatch.setattr(tailor, "pages", lambda pdf: 1 if "SIT314" not in printed[-1] else 2)
    paths = tailor.save(draft, JOB, tmp_path, "m")
    assert len(printed) == 5  # three font sizes, then two cuts at the smallest
    assert draft.trimmed == [("D1", 2), ("D1", 1)]
    md = paths["md"].read_text()
    assert "WAM: ~87" in md and "SIT314" not in md and "Relevant units" not in md
    assert "Cut to fit one page: Relevant units" in paths["report"].read_text()


def test_trimming_cuts_only_that_line_and_drops_an_old_pdf(tmp_path, monkeypatch):
    two = MASTER.replace("## Awards", "### Diploma — TAFE | 2023\n- WAM: ~87\n- Dean's List\n\n## Awards")
    two = two.replace("- WAM: ~87\n\n### Diploma", "- WAM: ~87\n- Dean's List\n\n### Diploma")
    draft = tailor.tailor(JOB, two, FACTS, lambda system, prompt: reply())
    printed = []
    monkeypatch.setattr(tailor, "to_pdf", lambda html_path, pdf: printed.append(html_path.read_text()) or True)
    monkeypatch.setattr(tailor, "pages", lambda pdf: 2 if len(printed) < 4 else 1)
    md = tailor.save(draft, JOB, tmp_path, "m")["md"].read_text()
    assert draft.trimmed == [("D2", 1)] and md.count("Dean's List") == 1
    (tmp_path / "old.pdf").write_text("stale")
    monkeypatch.setattr(tailor, "to_pdf", lambda html_path, pdf: False)
    assert "pdf" not in tailor.save(draft, JOB, tmp_path, "m", stem="old") and not (tmp_path / "old.pdf").exists()


def test_page_links_are_blue_with_short_labels():
    assert tailor.short_label("sam.dev", "https://sam.dev") == "sam.dev"
    page = tailor.inline("[sam.dev/projects/a](https://sam.dev/projects/a) · [sam.dev/writing/b](https://sam.dev/writing/b)"
                         " · [github.com/sam](https://github.com/sam) · [linkedin.com/in/sam](https://linkedin.com/in/sam)")
    assert '<a href="https://sam.dev/projects/a">Case study</a>' in page
    assert '<a href="https://sam.dev/writing/b">Paper</a>' in page
    assert '<a href="https://github.com/sam">GitHub</a>' in page and '<a href="https://linkedin.com/in/sam">LinkedIn</a>' in page
    contact = tailor.contact_html("Melbourne · sam@x.dev · [Mail](mailto:b@x.dev)")
    assert '<a href="mailto:sam@x.dev">sam@x.dev</a>' in contact and '<a href="mailto:b@x.dev">Mail</a>' in contact
    assert contact.count("mailto:") == 2
    for link in ("[sam@x.dev](mailto:sam@x.dev)", "[Contact](https://x.dev/?email=sam@x.dev)"):
        assert tailor.contact_html(link) == tailor.inline(link)
    draft = tailor.tailor(JOB, MASTER, FACTS, lambda s, p: reply())
    assert "a { color: #0b57d0;" in tailor.to_html(draft)
