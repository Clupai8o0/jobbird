"""Stage 2 A1: a CV tailored to one job, using only true facts.

The source is cv-master.md (PROFILE_PATH) plus data/facts.md, the facts the owner told jobbird. The LLM only picks
which projects and roles to show, orders them, rewords their bullets and writes the summary. Code copies every
heading, date, link, tech line, education line and award from the source, so those can't change, and check() flags
any number, name, tech term or link in the LLM's words that the source doesn't have.
"""

from __future__ import annotations

import html
import os
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Mapping

from jobbird.llm import first_json

SECTIONS = ("projects", "experience", "education", "awards", "skills")
MAX_PROJECTS, MAX_PROJECT_BULLETS = 3, 3  # one page: the 14 Oct test ran 18-21 bullets onto two
MAX_ROLES, MAX_ROLE_BULLETS = 3, 2
MAX_TOKENS = 16000  # thinking models spend part of this before they write

ITALIC = r"(?<!\w)\*(?=\S)([^*]+?)(?<=\S)\*(?!\w)"
FONT_SIZES = (9.6, 9.1, 8.6)  # pt: try smaller until the CV fits one page
NUM = re.compile(r"\d+(?:[.,]\d+)*")
WORD = re.compile(r"[A-Za-z][A-Za-z0-9+#]*(?:[.'][A-Za-z0-9]+)*")
ALWAYS_OK = {"e.g", "i.e", "etc", "i"}
LINK = re.compile(r"(?:https?://)?(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/[^\s)\]>,;]*")  # a link with a path
SITE = re.compile(r"(?:https?://)?(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?:/[^\s)\]>,;]*)?")  # a link, path or not
# Words that make a claim stronger than the source, or spell out a number. Like TECH_WORDS, they count in any case.
NUMBER_WORDS = {w: str(i) for i, w in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve".split()) if i > 1}
CLAIM_WORDS = {
    "production", "daily", "stakeholder", "stakeholders", "team", "teams", "tested", "enterprise", "dozen", "dozens",
    "hundred", "hundreds", "thousand", "thousands", "million", "millions", "billion", "billions", *NUMBER_WORDS,
}
# Tech words people often write in lower case, which the capital-letter test in check() would miss.
TECH_WORDS = {
    "java", "kotlin", "swift", "rust", "scala", "php", "perl", "haskell", "elixir", "dart", "flutter", "bash",
    "kubernetes", "k8s", "terraform", "ansible", "aws", "azure", "gcp", "kafka", "spark", "hadoop", "airflow",
    "pytorch", "tensorflow", "keras", "pandas", "numpy", "redis", "elasticsearch", "grpc", "linux", "agile",
    "scrum", "jira", "microservices", "serverless", "angular", "vue", "svelte", "django", "flask", "spring",
    "rails", "dotnet", "unity", "langchain", "mlops", "snowflake", "dbt", "tableau", "python", "docker", "react",
    "node", "nodejs", "sql", "mysql", "postgres", "nosql", "figma", "salesforce", "sap", "excel", "html", "css", "git",
    "github", "gitlab", "jenkins", "typescript", "javascript", "mongodb", "firebase", "supabase",
}
TRACKED = TECH_WORDS | CLAIM_WORDS
# Notes the owner leaves in cv-master.md for jobbird, not for employers: "> ..." lines, "(Sam, 25 Oct 2026: ...)",
# "Repo X is PRIVATE: don't link it", "Source: ~/Documents/...". A note saying to keep a line off drops the line.
NOTE_DROP = re.compile(r"\b(?:keep|leave) (?:this|it) (?:off|out of) (?:the |my )?(?:resume|cv)\b"
                       r"|\bnot for (?:the |my )?(?:resume|cv)\b", re.I)
NOTE_ASIDE = re.compile(r"\s*\((?:Sam|owner)\b[^()]*\b(?:19|20)\d\d:[^()]*\)", re.I)  # "(Sam, 25 Oct 2026: ...)"
NOTE_SENTENCE = re.compile(r"\bdon['’]?t link\b|\bdo not link\b|~/|/Users/|\b(?:internal |owner )?note(?: to self)?:", re.I)
SEEKING = re.compile(r"\b(?:seek\w*|looking for|available|open to|interested in)\b", re.I)
# A skill being learned: "Go (learning)", or any skill in a "Learning" or "Currently learning" group.
# Not "Machine Learning: PyTorch" or "scikit-learn".
LEARNING_ITEM = re.compile(r"\(\s*(?:currently\s+|still\s+)?learning\b", re.I)
LEARNING_GROUP = re.compile(r"(?:currently |now |still )?learning", re.I)
# Plain words a sentence or bullet may start with (stems, see _stem). Any other capitalised word that isn't in the
# source is treated as a name, even at the start: "Google intern ..." is caught.
COMMON = {
    "build", "built", "creat", "develop", "design", "lead", "led", "ship", "implement", "architect", "deliver",
    "configur", "establish", "solv", "writ", "wrote", "rewrot", "rewrit", "run", "ran", "manag", "own", "launch",
    "mak", "made", "set", "add", "integrat", "automat", "deploy", "maintain", "improv", "reduc", "cut", "grow", "grew",
    "organis", "organiz", "coordinat", "found", "co-found", "work", "help", "support", "mentor", "teach", "taught",
    "present", "research", "analys", "analyz", "test", "plan", "prototyp", "refactor", "migrat", "model", "map", "us",
    "combin", "connect", "extend", "enabl", "handl", "host", "serv", "scal", "optimis", "optimiz", "streamlin",
    "restructur", "introduc", "initiat", "won", "win", "earn", "collaborat", "partner", "train", "document",
    "author", "defin", "driv", "drove", "overs", "direct", "produc", "generat", "prepar", "review", "assist", "provid",
    "kept", "keep", "turn", "mov", "brought", "bring", "start", "finish", "complet", "achiev", "contribut", "engineer",
    "program", "cod", "debug", "fix", "resolv", "investigat", "identifi", "evaluat", "select", "chos", "adopt",
    "appli", "rebuilt", "rebuild", "pair", "wir", "shap", "expand", "secur", "validat", "track", "measur", "monitor", "use", "back",
    "also", "and", "the", "a", "an", "as", "at", "by", "for", "from", "in", "into", "of", "on", "over", "to", "with",
    "within", "across", "after", "before", "dur", "through", "while", "via", "includ", "both", "each", "every", "all",
    "two", "three", "four", "five", "first", "final", "final-year", "penultimate", "penultimate-year", "current",
    "currently", "now", "then", "this", "that", "these", "those", "their", "its", "it", "one", "some", "most", "more",
    "full", "end", "open", "availabl", "look", "seek", "keen", "interest", "strong", "experienc", "hands-on",
    "student", "computer", "scienc", "softwar", "graduat", "intern", "internship", "developer", "full-stack", "web",
    "product", "project", "platform", "app", "application", "system", "team", "club", "member", "president",
}

SYSTEM = """You tailor a CV to one job. You may only reorder, trim and reword what the SOURCE CV and FACTS say.
Never add a skill, tool, project, employer, date, number, award or link they don't have, even if the job asks for it,
and never make a claim stronger than the source says.
If the job wants something the source lacks, put it in "gaps" instead.
Copy every number exactly as the source writes it. Use Australian English and plain, specific words, no buzzwords.
Write the summary the way CVs do, with no "I", "he", "she" or "has" (e.g. "Computer Science student who built ...").
The last sentence of the SOURCE summary may be out of date: for what the owner is looking for and when, FACTS win.
These break the truth rule too: saying something was tested, used in production, used daily, or done with
stakeholders or a team when the source doesn't say so; showing a "learning" skill as a strength; moving a claim from
one project or role to another, or into the summary for a different one.
The CV must fit one page: 3 projects with 2 or 3 bullets each, and up to 3 roles with 1 or 2 bullets each.
Keep each bullet under 30 words.

Reply with only this JSON:
{"summary": "2 or 3 sentences for the top of the CV, aimed at this job",
 "sections": ["projects", "experience", "education", "awards", "skills"],
 "projects": [{"key": "P1", "bullets": ["..."]}],
 "experience": [{"key": "E1", "bullets": ["..."]}],
 "skills": {"Languages": ["TypeScript"]},
 "changes": ["one short line per main change, and why"],
 "gaps": ["one short line per thing the job asks for that the source doesn't show"]}
"sections" is the order to show them in. List projects and experience best match first, by key.
In "skills" keep the source's group names and copy items exactly (brackets included), most relevant first;
leave out items that don't help this job."""


class TailorError(Exception):
    pass


@dataclass
class Item:
    key: str  # P1, E2 ...: what the LLM refers to
    heading: str  # the ### line, as written
    meta: str = ""  # the italic line under it (tech stack, clients), as written
    bullets: list[str] = field(default_factory=list)

    @property
    def name(self) -> str:
        return plain(self.heading.split(" | ")[0])


@dataclass
class Master:
    name: str = ""
    contact: str = ""
    summary: str = ""
    projects: list[Item] = field(default_factory=list)
    experience: list[Item] = field(default_factory=list)
    education: list[Item] = field(default_factory=list)
    awards: list[str] = field(default_factory=list)
    skills: dict[str, list[str]] = field(default_factory=dict)
    text: str = ""


@dataclass
class Draft:
    master: Master
    summary: str
    sections: list[str]
    projects: list[tuple[Item, list[str]]]
    experience: list[tuple[Item, list[str]]]
    skills: dict[str, list[str]]
    changes: list[str] = field(default_factory=list)
    gaps: list[str] = field(default_factory=list)
    attempts: int = 1
    first_problems: list[str] = field(default_factory=list)  # rules the first reply broke
    removed: list[str] = field(default_factory=list)  # what code took out because the last reply still broke them
    trimmed: list[tuple[str, int]] = field(default_factory=list)  # (item key, bullet index) save() cut to fit one page


def plain(md: str) -> str:
    """Markdown inline text without links, bold, italics or code marks."""
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", md)
    s = re.sub(r"\*\*(.+?)\*\*", r"\1", s)
    s = re.sub(ITALIC, r"\1", s)  # a lone * (as in *.gov.au) stays
    return s.replace("`", "").strip()


def strip_notes(text: str) -> str:
    """The text without the owner's notes to self: "" if the note says to leave the whole line out."""
    if NOTE_DROP.search(text):
        return ""
    text = NOTE_ASIDE.sub("", text)
    kept = [s for s in re.split(r"(?<=[.!?])\s+", text) if not NOTE_SENTENCE.search(s)]
    return " ".join(kept).strip()


def leaks(text: str) -> list[str]:
    """Owner notes still in a finished CV."""
    lines = [line for line in text.splitlines() if line.strip().startswith(">")]
    lines += [s for s in re.split(r"(?<=[.!?])\s+|\n", text)
              if NOTE_DROP.search(s) or NOTE_SENTENCE.search(s) or NOTE_ASIDE.search(s)]
    return [line.strip() for line in lines if line.strip()]


def parse_master(text: str) -> Master:
    if text.startswith("---"):
        end = text.find("\n---", 3)
        text = text[end + 4:] if end > 0 else text
    m = Master(text=text)
    section, item = "", None
    prefixes = {"projects": "P", "experience": "E", "education": "D"}
    quote = False
    for raw in text.splitlines():
        line = raw.strip()
        # The owner's notes to self, never CV text: a "> " block runs until a blank line, as in Markdown.
        quote = bool(line) and (quote or line.startswith(">"))
        if quote:
            continue
        if line.startswith("- "):
            body = strip_notes(line[2:])
            if not body:
                continue
            line = f"- {body}"
        elif line.startswith("*") or section in ("summary", "awards"):
            line = strip_notes(line)
            if not line:
                continue
        if not line or line == "---":
            continue
        if line.startswith("# "):
            m.name = line[2:].strip()
        elif line.startswith("## "):
            section, item = line[3:].strip().lower(), None
        elif not section:
            m.contact = m.contact or line
        elif section == "summary":
            m.summary = f"{m.summary} {line}".strip()
        elif section in prefixes and line.startswith("### "):
            items = getattr(m, section)
            item = Item(f"{prefixes[section]}{len(items) + 1}", line[4:].strip())
            items.append(item)
        elif section in prefixes and item:
            if line.startswith("- "):
                item.bullets.append(line[2:].strip())
            elif not item.bullets and not item.meta and line.startswith("*"):
                item.meta = line
        elif section == "awards" and line.startswith("- "):
            m.awards.append(line[2:].strip())
        elif section == "skills":
            hit = re.match(r"\*\*(.+?):\*\*\s*(.*)", line)
            if hit:
                m.skills[hit.group(1).strip()] = [s.strip() for s in hit.group(2).split("·") if s.strip()]
    return m


def load_facts(path: Path) -> str:
    """The "- " lines of the facts note: things the owner told jobbird that a CV may use."""
    if not path.exists():
        return ""
    return "\n".join(line.strip() for line in path.read_text().splitlines() if line.strip().startswith("- "))


# Checking -----------------------------------------------------------------


def _base(word: str) -> str:
    w = word.lower()
    return w[:-2] if w.endswith("'s") else w


def _stem(word: str) -> str:
    for suffix in ("ing", "ed", "es", "s", "ment", "er", "e"):
        if word.endswith(suffix) and len(word) - len(suffix) >= 3:
            word = word[: -len(suffix)]
            doubled = len(word) >= 4 and word[-1] == word[-2] and word[-1] not in "aeiou"
            return word[:-1] if doubled else word  # shipped -> ship, added -> add
    return word


def _site(url: str) -> str:
    return re.sub(r"^(?:https?://)?(?:www\.)?", "", url.lower()).rstrip("./")


def check(text: str, source: str) -> list[str]:
    """Numbers, names, tech terms, claim words and links in ``text`` that ``source`` doesn't have."""
    words = {_base(w) for w in WORD.findall(source)}
    stems = {_stem(w) for w in words} | COMMON
    numbers = {n.replace(",", "") for n in NUM.findall(source)}
    sites = {_site(u) for u in SITE.findall(source)}
    found = [u.rstrip("./") for u in LINK.findall(text) if _site(u) not in sites]  # whole link, not a cut-down one
    found += [n for n in NUM.findall(text) if n.replace(",", "") not in numbers]
    for hit in WORD.finditer(text):
        w = hit.group()
        lw = _base(w)
        if lw in ALWAYS_OK:
            continue
        one = lw.removesuffix("s")
        if {lw, one} & TRACKED:  # only as the source writes it, or its plural (claim words: or its singular)
            claim = bool({lw, one} & CLAIM_WORDS) and f"{lw}s" in words
            plural = one != lw and one in TRACKED and one in words  # "teams" from "team", not "css" from "CS"
            if not (lw in words or plural or claim or NUMBER_WORDS.get(lw) in numbers):
                found.append(w)
            continue
        if lw in words or one in words or f"{lw}s" in words:
            continue
        before = text[:hit.start()].rstrip()
        starts_sentence = not before or before[-1] in ".!?:;—–"
        name_like = any(c.isupper() for c in w[1:]) or any(c in w for c in "0123456789.+#")
        plain_start = starts_sentence and (lw in COMMON or _stem(lw) in stems)
        if name_like or (w[0].isupper() and not plain_start):
            found.append(w)
    return list(dict.fromkeys(found))


def _item_text(it: Item) -> str:
    return "\n".join([it.heading, it.meta, *it.bullets])


@dataclass
class Sources:
    """What each part of a draft is checked against, so a claim can't move to a part the source doesn't put it in."""
    summary: str  # the whole CV and facts, without the summary's stale last sentence or skills being learned
    learning: list[str]  # skills the CV lists as being learned ("Go (learning)", a "Currently learning" group)
    items: dict[str, str]  # P1, E2 ...: that item's own heading, tech line and bullets, plus facts


def sources(m: Master, facts: str) -> Sources:
    learning = [s for g, items in m.skills.items() for s in items
                if LEARNING_ITEM.search(s) or LEARNING_GROUP.fullmatch(g.strip())]
    skills = [f"{g}: " + " · ".join(s for s in items if s not in learning) for g, items in m.skills.items()]
    parts = [m.name, m.contact, source_summary(m), *map(_item_text, m.projects + m.experience + m.education),
             *m.awards, *skills, facts]
    return Sources("\n".join(parts), learning, {it.key: f"{_item_text(it)}\n{facts}" for it in m.projects + m.experience})


def _name_spans(sentence: str, name: str) -> list[tuple[int, int]]:
    """Where a skill name appears. Names of 1-2 letters ("Go", "R") match case too, so the verb "go" doesn't count."""
    flags = 0 if len(name) <= 2 else re.I
    return [m.span() for m in re.finditer(rf"(?<!\w){re.escape(name)}(?!\w)", sentence, flags)]


def _said_learning(sentence: str, start: int, end: int) -> bool:
    """True when the name at sentence[start:end] is called one being learned: "learning Go", "learning to build with
    Go", "learning Rust and Go", "Go (learning)". Not "learned Go", "machine-learning Go", "Go (learning curve)" or
    "learning Go, and building Go services": verbs only right after "learning", then only other names and "and"."""
    if re.match(r"\s*\(\s*(?:currently\s+|still\s+)?learning\s*\)", sentence[end:], re.I):
        return True
    name = re.escape(sentence[start:end])
    other = rf"(?!{name}(?!\w))[A-Z][\w.#+-]*(?:\s+[A-Z][\w.#+-]*)*"  # a capitalised name, not this one again
    hit = re.search(rf"(?i:\blearning(?:\W+(?:to|use|using|build|building|write|writing|with|the|basics|of))*)\W+"
                    rf"(?:{other}(?:\s*,\s*(?:(?i:and)\s+)?|\s+(?i:and)\s+))*$", sentence[:start])
    return bool(hit) and not re.search(r"\b(?:machine|deep|reinforcement)[\s-]*$", sentence[:hit.start()], re.I)


def check_summary(summary: str, src: Sources) -> list[str]:
    """Like check(), and a skill the CV says is being learned may only appear right after "learning" (or before
    "(learning)"). Those mentions are then taken out, so the rest of the sentence is still checked."""
    names = {n for s in src.learning if (n := re.sub(r"\s*\(.*?\)", "", s).strip())}  # "Go (learning)" -> "Go"
    source = f"{src.summary}\nCurrently learning"  # the word itself, not the skills being learned
    found = []
    for sentence in re.split(r"(?<=[.!?])\s+", summary):
        rest = sentence
        for name in sorted(names, key=len, reverse=True):  # "React Native" before "React"
            for start, end in _name_spans(sentence, name):
                if not rest[start:end].strip():  # part of a longer name already let through
                    continue
                if _said_learning(sentence, start, end):
                    rest = rest[:start] + " " * (end - start) + rest[end:]
                else:
                    found.append(sentence[start:end])
        found += check(rest, source)
    return list(dict.fromkeys(found))


def find_problems(draft: Draft, facts: str) -> list[str]:
    src = sources(draft.master, facts)
    bad = check_summary(draft.summary, src)
    out = [f"summary: {', '.join(bad)} not in the source (or only as a skill being learned)"] if bad else []
    for item, bullets in draft.projects + draft.experience:
        for b in bullets:
            bad = check(b, src.items[item.key])
            if bad:
                out.append(f"{item.key} ({item.name}): {', '.join(bad)} not in {item.key} in the source "
                           f"(a claim can't move to another item)")
    return out


# Asking the LLM -----------------------------------------------------------


def source_block(m: Master) -> str:
    out = [f"SUMMARY: {m.summary}", ""]
    for label, items in (("PROJECTS", m.projects), ("EXPERIENCE", m.experience)):
        out.append(label)
        for it in items:
            out.append(f"{it.key} {plain(it.heading)}")
            if it.meta:
                out.append(f"   {plain(it.meta)}")
            out += [f"   - {plain(b)}" for b in it.bullets]
        out.append("")
    out.append("EDUCATION (shown as written)")
    for it in m.education:
        out += [plain(it.heading)] + [f"   - {plain(b)}" for b in it.bullets]
    out += ["", "AWARDS (shown as written)"] + [f"   - {plain(a)}" for a in m.awards]
    out += ["", "SKILLS"] + [f"{group}: {' · '.join(items)}" for group, items in m.skills.items()]
    return "\n".join(out)


def build_prompt(job: Mapping, m: Master, facts: str, problems: list[str] = ()) -> str:
    lines = [f"# Job: {job['title']} at {job['company']} ({job.get('location') or ''})", job.get("description") or "",
             "", "# SOURCE CV", source_block(m), "", "# FACTS the owner told jobbird", facts or "(none)"]
    if problems:
        lines += ["", "# Your last draft broke the rules. Fix these, keep everything else true:"]
        lines += [f"- {p}" for p in problems]
    return "\n".join(lines)


def as_list(value) -> list:
    return value if isinstance(value, list) else []


def read_reply(text: str, m: Master) -> tuple[Draft | None, list[str]]:
    """The draft in an LLM reply, and what it got wrong that code already fixed (unknown items, made-up skills)."""
    data = first_json(text, dict)
    if not data:
        return None, ["the reply was not the JSON asked for"]
    issues: list[str] = []

    def pick(entries, items: list[Item], cap: int, bullet_cap: int) -> list[tuple[Item, list[str]]]:
        by_key, out, seen = {it.key: it for it in items}, [], set()
        for entry in as_list(entries):
            if not isinstance(entry, dict):
                continue
            key = str(entry.get("key", "")).strip()
            if key in seen:
                continue
            it = by_key.get(key)
            if not it:
                issues.append(f"item {key!r} is not in the source")
                continue
            seen.add(key)
            bullets = [plain(str(b)) for b in as_list(entry.get("bullets")) if plain(str(b))]
            out.append((it, (bullets or [plain(b) for b in it.bullets])[:bullet_cap]))
        return out[:cap]

    skills: dict[str, list[str]] = {}
    raw_skills = data.get("skills")
    for group, items in (raw_skills.items() if isinstance(raw_skills, dict) else []):
        src = m.skills.get(str(group))
        if src is None:
            issues.append(f"skills group {group!r} is not in the source")
            continue
        lookup, kept = {s.lower(): s for s in src}, []
        for x in as_list(items):
            s = lookup.get(str(x).strip().lower())
            if s is None:
                issues.append(f"skill {x!r} is not in the source's {group} list")
            elif s not in kept:
                kept.append(s)
        if kept:
            skills[str(group)] = kept
    sections = list(dict.fromkeys(s for s in as_list(data.get("sections")) if s in SECTIONS))
    projects = pick(data.get("projects"), m.projects, MAX_PROJECTS, MAX_PROJECT_BULLETS)
    draft = Draft(
        master=m,
        summary=plain(str(data.get("summary") or "")),  # plain(): the LLM can't add links
        sections=sections + [s for s in SECTIONS if s not in sections],
        projects=projects or [(it, [plain(b) for b in it.bullets[:MAX_PROJECT_BULLETS]]) for it in m.projects[:3]],
        experience=pick(data.get("experience"), m.experience, MAX_ROLES, MAX_ROLE_BULLETS),
        skills=skills or dict(m.skills),
        changes=[str(c) for c in as_list(data.get("changes")) if str(c).strip()],
        gaps=[str(g) for g in as_list(data.get("gaps")) if str(g).strip()],
    )
    return draft, issues


def source_summary(m: Master) -> str:
    """The source summary, less its last sentence when that says what the owner is seeking: it goes stale."""
    sentences = re.split(r"(?<=[.!?])\s+", m.summary.strip())
    return " ".join(sentences[:-1] if SEEKING.search(sentences[-1]) else sentences)


def enforce(draft: Draft, facts: str) -> None:
    """Take out any summary or bullet that still has a fact the source doesn't give that part."""
    src = sources(draft.master, facts)
    if check_summary(draft.summary, src) or not draft.summary:
        draft.removed.append("summary: went back to your CV's own words")
        draft.summary = source_summary(draft.master)
    for item, bullets in draft.projects + draft.experience:
        item_src = src.items[item.key]
        keep = [b for b in bullets if not check(b, item_src)]
        for b in bullets:
            if b not in keep:
                draft.removed.append(f"{item.name}: dropped \"{b}\" ({', '.join(check(b, item_src))} not in that part of your CV)")
        if not keep:
            keep = [plain(b) for b in item.bullets[:2]]
            draft.removed.append(f"{item.name}: used your CV's own bullets")
        bullets[:] = keep


def tailor(job: Mapping, master_text: str, facts: str, ask: Callable[[str, str], str]) -> Draft:
    """One CV for ``job``. Asks twice at most: the second time with what the first broke."""
    m = parse_master(master_text)
    if not m.projects and not m.experience:
        raise TailorError("Couldn't read any projects or experience in your CV (needs ## Projects / ## Experience).")
    draft, problems, first = None, [], None
    for attempt in (1, 2):
        new, issues = read_reply(ask(SYSTEM, build_prompt(job, m, facts, problems)), m)
        problems = issues + (find_problems(new, facts) if new else [])
        if first is None:
            first = list(problems)
        if new:
            draft = new
            draft.attempts = attempt
        if new and not problems:
            break
    if draft is None:
        raise TailorError("The LLM didn't return a CV. Try again, or another model with --model.")
    draft.first_problems = first or []
    enforce(draft, facts)
    left = leaks(to_markdown(draft))
    if left:
        raise TailorError("The CV still has a note meant only for you, so it wasn't saved: " + " | ".join(left[:3]))
    return draft


# Writing it out -----------------------------------------------------------


def short_label(label: str, url: str) -> str:
    """A link's words on the page: a label that is a long address becomes a word. The href stays whole."""
    if " " in label or "/" not in label:
        return label
    for part, word in (("linkedin.com", "LinkedIn"), ("github.com", "GitHub"), ("/projects/", "Case study"),
                       ("/writing/", "Paper")):
        if part in url:
            return word
    return label


def inline(md: str) -> str:
    s = html.escape(md)
    s = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", lambda h: f'<a href="{h[2]}">{short_label(h[1], h[2])}</a>', s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(ITALIC, r"<em>\1</em>", s)
    return re.sub(r"`(.+?)`", r"<code>\1</code>", s)


def _blocks(draft: Draft) -> list[tuple[str, list[tuple[Item | None, list[str]]]]]:
    """(section title, [(item, bullets)]) in the draft's order; bullets are markdown."""
    m = draft.master
    parts = {
        "projects": ("Projects", draft.projects),
        "experience": ("Experience", draft.experience),
        "education": ("Education", [(it, [b for i, b in enumerate(it.bullets) if (it.key, i) not in draft.trimmed])
                                    for it in m.education]),
        "awards": ("Awards", [(None, m.awards)] if m.awards else []),
        "skills": ("Skills", [(None, [f"**{g}:** {' · '.join(items)}" for g, items in draft.skills.items()])]),
    }
    return [parts[s] for s in draft.sections if parts[s][1]]


def to_markdown(draft: Draft) -> str:
    m = draft.master
    out = [f"# {m.name}", "", m.contact, "", draft.summary, ""]
    for title, entries in _blocks(draft):
        out += [f"## {title}", ""]
        for item, bullets in entries:
            if item:
                out.append(f"### {item.heading}")
                if item.meta:
                    out.append(item.meta)
            prefix = "" if title == "Skills" else "- "
            out += [f"{prefix}{b}" + ("  " if not prefix else "") for b in bullets] + [""]
    return "\n".join(out).rstrip() + "\n"


CSS = """
@page { size: A4; margin: 11mm 13mm; }
body { font-family: "Helvetica Neue", Arial, sans-serif; font-size: FONTpt; line-height: 1.32; color: #111; margin: 0; }
h1 { font-size: 19pt; margin: 0 0 2px; letter-spacing: .3px; }
.contact { color: #333; margin-bottom: 7px; }
.summary { margin: 0 0 6px; }
h2 { font-size: 10pt; text-transform: uppercase; letter-spacing: .8px;
     margin: 10px 0 3px; }
.item { margin: 0 0 5px; break-inside: avoid; }
.head { display: flex; justify-content: space-between; gap: 12px; }
.head .title { font-weight: 600; }
.head .side { color: #444; white-space: nowrap; }
.meta { color: #555; font-size: .92em; }
ul { margin: 1px 0 0 15px; padding: 0; }
li { margin: 0 0 1px; }
.skills p { margin: 0 0 1px; }
a { color: #0b57d0; text-decoration: none; }
.title a, .side a { font-weight: 400; }
code { font-family: inherit; }
"""


def contact_html(contact: str) -> str:
    """The contact line, with a plain email address made a link too. Existing links are left alone."""
    parts = re.split(r"(\[[^\]]+\]\([^)\s]+\))", contact)  # odd positions are links
    for i in range(0, len(parts), 2):
        parts[i] = re.sub(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", r"[\g<0>](mailto:\g<0>)", parts[i])
    return inline("".join(parts))


def to_html(draft: Draft, font: float = FONT_SIZES[0]) -> str:
    m = draft.master
    body = [f"<h1>{inline(m.name)}</h1>", f'<div class="contact">{contact_html(m.contact)}</div>',
            f'<p class="summary">{inline(draft.summary)}</p>']
    for title, entries in _blocks(draft):
        body.append(f"<h2>{title}</h2>")
        for item, bullets in entries:
            if title == "Skills":
                body.append('<div class="skills">' + "".join(f"<p>{inline(b)}</p>" for b in bullets) + "</div>")
                continue
            parts = ['<div class="item">']
            if item:
                left, _, side = item.heading.partition(" | ")
                parts.append(f'<div class="head"><span class="title">{inline(left)}</span>'
                             f'<span class="side">{inline(side)}</span></div>')
                if item.meta:
                    parts.append(f'<div class="meta">{inline(item.meta)}</div>')
            parts.append("<ul>" + "".join(f"<li>{inline(b)}</li>" for b in bullets) + "</ul></div>")
            body.append("".join(parts))
    return (f'<!doctype html><html><head><meta charset="utf-8"><title>{html.escape(m.name)} CV</title>'
            f"<style>{CSS.replace('FONT', str(font))}</style></head><body>{''.join(body)}</body></html>")


def report(draft: Draft, job: Mapping, model: str) -> str:
    m = draft.master
    shown = {it.key for it, _ in draft.projects + draft.experience}
    left_out = [it.name for it in m.projects + m.experience if it.key not in shown]
    skills_out = [s for g, items in m.skills.items() for s in items if s not in draft.skills.get(g, [])]
    out = [f"# CV for {job['title']} at {job['company']}", "", f"Job: {job.get('url') or ''}", f"Model: {model}", ""]
    out += ["## What changed", ""] + [f"- {c}" for c in draft.changes or ["(the model gave no notes)"]]
    out += [f"- Order: {', '.join(draft.sections)}",
            f"- Projects shown: {', '.join(it.name for it, _ in draft.projects)}"]
    if left_out:
        out.append(f"- Left out: {', '.join(left_out)}")
    if skills_out:
        out.append(f"- Skills left out: {', '.join(skills_out)}")
    if draft.trimmed:
        bullets = {(it.key, i): b for it in m.education for i, b in enumerate(it.bullets)}
        out.append(f"- Cut to fit one page: {'; '.join(plain(bullets[k])[:60] for k in draft.trimmed)}")
    out += ["", "## The job asks for things your CV doesn't show", ""] + [f"- {g}" for g in draft.gaps or ["(none)"]]
    out += ["", "## Truth check", ""]
    if draft.first_problems:
        out.append(f"- The first draft broke the rules {len(draft.first_problems)} times, so jobbird asked again:")
        out += [f"  - {p}" for p in draft.first_problems]
    out += [f"- {r}" for r in draft.removed]
    if not draft.first_problems and not draft.removed:
        out.append("- No new numbers, names, tech words or links, and none moved to another project or role.")
    out.append("- jobbird checks words, not meaning: read every line before you send it.")
    if "cover letter" in (job.get("description") or "").lower():
        out += ["", "The posting mentions a cover letter. jobbird writes one only when the application form asks."]
    return "\n".join(out) + "\n"


CHROME_PATHS = ("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                "/Applications/Chromium.app/Contents/MacOS/Chromium")


def find_chrome() -> str | None:
    env = os.environ.get("JOBBIRD_CHROME")
    for path in [env, *CHROME_PATHS, shutil.which("chromium"), shutil.which("google-chrome")]:
        if path and Path(path).is_file() and os.access(path, os.X_OK):
            return path
    return None


def to_pdf(html_path: Path, pdf_path: Path) -> bool:
    """Print the page to PDF with headless Chrome. False when there's no Chrome or it failed."""
    chrome = find_chrome()
    if not chrome:
        return False
    pdf_path.unlink(missing_ok=True)
    with tempfile.TemporaryDirectory() as profile:  # its own profile, so a running Chrome isn't touched
        try:
            subprocess.run([chrome, "--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
                            f"--user-data-dir={profile}", "--no-pdf-header-footer", f"--print-to-pdf={pdf_path}",
                            html_path.resolve().as_uri()], capture_output=True, timeout=120, check=False)
        except (subprocess.TimeoutExpired, OSError):
            return False
    return pdf_path.exists() and pdf_path.stat().st_size > 0


def pages(pdf_path: Path) -> int:
    data = pdf_path.read_bytes()
    return data.count(b"/Type /Page") - data.count(b"/Type /Pages")


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:30] or "job"


def cv_stem(job: Mapping) -> str:
    """File name (no extension) of a job's tailored CV: <job id>-<company>."""
    return f"{job['id']}-{slug(job['company'] or '')}"


def save(draft: Draft, job: Mapping, out_dir: Path, model: str, stem: str = "") -> dict[str, Path]:
    """Write <stem>.md, .html, .pdf (when Chrome is there) and -report.md. Returns the paths written.

    The PDF is printed at smaller font sizes until it fits one page. If the smallest still runs over, education lines
    (copied as written, so the LLM can't shorten them) are cut from the end, never an item's first line."""
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = stem or cv_stem(job)
    paths = {"md": out_dir / f"{stem}.md", "html": out_dir / f"{stem}.html", "report": out_dir / f"{stem}-report.md"}
    pdf = out_dir / f"{stem}.pdf"
    spare = [(it.key, i) for it in reversed(draft.master.education) for i in reversed(range(1, len(it.bullets)))]
    pdf.unlink(missing_ok=True)  # never leave an older run's PDF beside this CV
    sizes = list(FONT_SIZES)
    while True:
        paths["html"].write_text(to_html(draft, sizes[0]))
        if not to_pdf(paths["html"], pdf):
            paths.pop("pdf", None)
            break
        paths["pdf"] = pdf
        if pages(pdf) <= 1:
            break
        if len(sizes) > 1:
            sizes.pop(0)
        elif spare:
            draft.trimmed.append(spare.pop(0))
        else:
            break
    paths["md"].write_text(to_markdown(draft))
    paths["report"].write_text(report(draft, job, model))
    return paths
