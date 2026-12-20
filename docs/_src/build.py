#!/usr/bin/env python3
"""Build the GitHub Pages site in docs/ from the repo's Markdown. Needs pandoc.

Run from anywhere: python3 docs/_src/build.py
"""
import html, json, pathlib, posixpath, re, subprocess

SRC = pathlib.Path(__file__).resolve().parent
OUT = SRC.parent
ROOT = OUT.parent
REPO = "https://github.com/ezrover/T3Code-Factory"
README, INSTALL, GUIDE, CONTRIB = "README.md", "INSTALL.md", "factory/README.md", "CONTRIBUTING.md"


def sections(path):
    """Map each '## ' heading of a repo file to its block, ignoring fenced code."""
    out, name, fence = {}, None, False
    for line in (ROOT / path).read_text(encoding="utf-8").splitlines():
        if line.lstrip().startswith("```"):
            fence = not fence
        if not fence and line.startswith("## "):
            name = line[3:].strip()
            out[name] = []
        if name:
            out[name].append(line)
    return {k: "\n".join(v).strip() for k, v in out.items()}


# (group, slug, nav title, page title, description, parts)
# A part is a hand-written file in _src, or (repo file, heading).
PAGES = [
    ("Start here", "index", "Overview", None, "What the Factory does.", ["overview.md"]),
    ("Start here", "get-started", "Get started", "Get started", "Install the Factory and run a first goal.",
     [(README, "Quick start"), (INSTALL, "Setup"), (INSTALL, "First goal")]),
    ("Using it", "how-it-works", "How a run works", "How a run works", "The steps of a run and the goal file.",
     [(GUIDE, "How a run works"), (GUIDE, "The goal file")]),
    ("Using it", "approvals", "Approvals", "Answering the Factory", "Where questions appear and what each one decides.",
     [(README, "Answering the Factory's questions"), (GUIDE, "Questions the Factory asks")]),
    ("Using it", "branches", "Branches and stopping", "Branches, merging and stopping", "What happens to your code.",
     [(GUIDE, "Branches and merging"), (GUIDE, "When a start is refused or skipped"), (GUIDE, "Stopping a goal")]),
    ("Using it", "automation", "Automation", "Automation", "Recurring, webhook, issue and monitor goals.",
     [(INSTALL, "Automation")]),
    ("Reference", "settings", "Settings", "Settings and runtime modes", "Every .factory.json key.",
     [(INSTALL, "Settings (`.factory.json`)"), (INSTALL, "Runtime modes and full access")]),
    ("Reference", "models", "Models and hardware", "Models and hardware", "Which models the Factory uses and why.", ["models.md"]),
    ("Reference", "commands", "Commands", "Commands", "Every command and flag.",
     [(GUIDE, "Commands"), (GUIDE, "Using the desktop app's CLI")]),
    ("Reference", "self-improvement", "Self-improvement", "Self-improvement and records",
     "The closing review, the files written and known limits.",
     [(GUIDE, "Self-improvement"), (GUIDE, "What the Factory writes"), (GUIDE, "Limits of standalone")]),
    ("Help", "troubleshooting", "Troubleshooting", "Troubleshooting and upgrades", "Fix a stuck start, upgrade or remove.",
     [(INSTALL, "Troubleshooting"), (INSTALL, "Upgrading and removing")]),
    ("Help", "faq", "FAQ", None, "Short answers to common questions.", ["faq.md"]),
    ("Help", "contributing", "Contributing", "Contributing", "Privacy gate and tests.",
     ["contributing-intro", (GUIDE, "Tests")]),
]


def slugify(heading):
    """GitHub's heading anchor."""
    return re.sub(r"[^\w\- ]", "", heading.lower()).replace(" ", "-")


cache = {p: sections(p) for p in (README, INSTALL, GUIDE)}
markdown, anchors, files = {}, {}, {}
for _, slug, _, title, _, parts in PAGES:
    chunks = [f"# {title}"] if title else []
    origin = []
    for part in parts:
        if part == "contributing-intro":
            body = (ROOT / CONTRIB).read_text(encoding="utf-8").split("\n", 1)[1].strip()
            origin.append((CONTRIB, body))
            files[CONTRIB] = slug
        elif isinstance(part, str):
            origin.append(("docs/_src/" + part, (SRC / part).read_text(encoding="utf-8")))
        else:
            path, name = part
            body = cache[path][name]  # KeyError = a heading was renamed
            if not origin and name == title:
                # The page title already supplies this heading and its link target.
                body = body.removeprefix(f"## {name}\n").lstrip()
            origin.append((path, body))
            anchors[(path, slugify(name.replace("`", "")))] = slug
            for h in re.findall(r"^#{3,4} (.+)$", body, re.M):
                anchors[(path, slugify(h.replace("`", "")))] = slug
    markdown[slug] = (chunks, origin)
files.update({README: "index", INSTALL: "get-started", GUIDE: "how-it-works"})


def rewrite(text, source, slug):
    """Point repo-relative links at site pages, or at GitHub when no page holds them."""
    def fix(m):
        url = m.group(1)
        if re.match(r"[a-z]+:", url):
            return m.group(0)
        path, _, frag = url.partition("#")
        if source.startswith("docs/_src/") and path.endswith(".html"):
            return m.group(0)
        base = posixpath.dirname(source)
        target = posixpath.normpath(posixpath.join(base, path)) if path else source
        if frag and (target, frag) in anchors:
            page = anchors[(target, frag)]
            return f"]({'' if page == slug else page + '.html'}#{frag})"
        if not frag and target in files:
            return f"]({files[target]}.html)"
        kind = "tree" if (ROOT / target).is_dir() else "blob"
        return f"]({REPO}/{kind}/main/{target}{'#' + frag if frag else ''})"
    return re.sub(r"\]\(([^)\s]+)\)", fix, text)


def pandoc(text):
    return subprocess.run(["pandoc", "-f", "markdown-citations-smart+lists_without_preceding_blankline+gfm_auto_identifiers",
                           "-t", "html5", "--syntax-highlighting=none" if NEW else "--no-highlight"],
                          input=text, capture_output=True, text=True, check=True).stdout


NEW = "--syntax-highlighting" in subprocess.run(["pandoc", "--help"], capture_output=True, text=True).stdout
search = []
for i, (group, slug, nav_title, _, desc, _) in enumerate(PAGES):
    chunks, origin = markdown[slug]
    md = "\n\n".join(chunks + [rewrite(body, source, slug) for source, body in origin]) + "\n"
    body = pandoc(md).replace("<table", '<div class="scroll"><table').replace("</table>", "</table></div>")
    nav, last = [], None
    for g, s, t, *_ in PAGES:
        if g != last:
            nav.append(f"<h2>{g}</h2>")
            last = g
        current = ' aria-current="page"' if s == slug else ""
        nav.append(f'<a href="{s}.html"{current}>{t}</a>')
    toc = "".join(f'<a href="#{a}">{re.sub("<[^>]+>", "", t)}</a>'
                  for a, t in re.findall(r'<h2 id="([^"]+)">(.*?)</h2>', body, re.S))
    pager = ""
    if i:
        pager += f'<a href="{PAGES[i-1][1]}.html"><small>Previous</small>{PAGES[i-1][2]}</a>'
    if i + 1 < len(PAGES):
        pager += f'<a class="next" href="{PAGES[i+1][1]}.html"><small>Next</small>{PAGES[i+1][2]}</a>'
    page = (SRC / "template.html").read_text(encoding="utf-8")
    for key, value in {"TITLE": nav_title, "DESC": html.escape(desc), "SLUG": slug, "NAV": "".join(nav),
                       "TOC": f"<h2>On this page</h2>{toc}" if toc else "", "PAGER": pager, "BODY": body}.items():
        page = page.replace("{{" + key + "}}", value)
    (OUT / f"{slug}.html").write_text(page, encoding="utf-8")
    (OUT / f"{slug}.md").write_text(md, encoding="utf-8")
    plain = html.unescape(re.sub(r"<[^>]+>", " ", body))
    search.append({"u": f"{slug}.html", "t": nav_title, "x": " ".join(plain.split())})

(OUT / "search.js").write_text("window.SEARCH=" + json.dumps(search) + ";\n", encoding="utf-8")
(OUT / "llms.txt").write_text("# T3Code-Factory\n\n" + "".join(
    f"- [{p[2]}]({p[1]}.md): {p[4]}\n" for p in PAGES), encoding="utf-8")
base = "https://ezrover.github.io/T3Code-Factory/"
(OUT / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "".join(
    f"  <url><loc>{base}{'' if s == 'index' else s + '.html'}</loc></url>\n" for s in [p[1] for p in PAGES]) + "</urlset>\n", encoding="utf-8")
(OUT / ".nojekyll").write_text("")
print(f"built {len(PAGES)} pages")
