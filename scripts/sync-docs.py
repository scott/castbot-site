#!/usr/bin/env python3
"""Sync and generate static CastBot documentation pages from the main castbot repo.

Usage:
  python3 scripts/sync-docs.py [path-to-castbot-repo]

Defaults to ../castbot relative to the castbot-site repository root.
Reads internal/docs/catalog.go and docs/**/*.md from the castbot repository and
generates static HTML pages under docs/ plus docs/search-index.json.
"""

from __future__ import annotations

import html
import json
import os
import posixpath
import re
import shutil
import sys
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable


SITE_ROOT = Path(__file__).resolve().parent.parent
CANONICAL_ORIGIN = "https://castbot.org"
GITHUB_REPO = "https://github.com/scott/castbot"


@dataclass
class Section:
    level: int
    title: str
    id: str
    content: str
    plain: str = ""


@dataclass
class DocEntry:
    slug: str
    file: str
    category: str
    title: str
    summary: str
    keywords: list[str]
    markdown: str = ""
    plain: str = ""
    sections: list[Section] = field(default_factory=list)


def heading_id(text: str) -> str:
    """Match castbot internal/md.HeadingID exactly."""
    out: list[str] = []
    prev_dash = False
    for ch in text.strip().lower():
        cat = unicodedata.category(ch)
        if cat[0] in ("L", "N"):
            out.append(ch)
            prev_dash = False
        elif ch == "-" or ch.isspace():
            if out and not prev_dash:
                out.append("-")
                prev_dash = True
    return "".join(out).strip("-")


def strip_md_links(text: str) -> str:
    while True:
        open_idx = text.find("[")
        if open_idx < 0:
            return text
        mid_idx = text.find("](", open_idx)
        if mid_idx < 0:
            return text
        close_idx = text.find(")", mid_idx + 2)
        if close_idx < 0:
            return text
        label = text[open_idx + 1 : mid_idx]
        text = text[:open_idx] + label + text[close_idx + 1 :]


def strip_markdown(src: str) -> str:
    """Produce searchable plain text matching internal/docs/catalog.go stripMarkdown."""
    out: list[str] = []
    for line in src.split("\n"):
        t = line.strip()
        if not t or t.startswith("```") or t.startswith("~~~"):
            continue
        if t.startswith("|") and "---" in t:
            continue
        t = t.lstrip("#>-* ")
        t = strip_md_links(t)
        t = t.replace("`", "").replace("**", "").replace("__", "").replace("|", " ")
        joined = " ".join(t.split())
        if joined:
            out.append(joined)
    return "\n".join(out)


def strip_inline_markup_for_heading(text: str) -> str:
    t = strip_md_links(text)
    t = t.replace("`", "").replace("**", "").replace("__", "").replace("~~", "")
    t = re.sub(r"(?<!\w)\*([^*]+)\*(?!\w)", r"\1", t)
    return t


def parse_sections(src: str) -> list[Section]:
    """Split markdown into h2/h3 sections while ignoring fenced code blocks."""
    lines = src.split("\n")
    raw: list[tuple[int, str, str, int]] = []
    seen: dict[str, int] = {}
    in_fence = False
    fence_mark = ""

    for i, line in enumerate(lines):
        trimmed = line.strip()
        if trimmed.startswith("```") or trimmed.startswith("~~~"):
            mark = trimmed[:3]
            if not in_fence:
                in_fence = True
                fence_mark = mark
            elif trimmed.startswith(fence_mark):
                in_fence = False
                fence_mark = ""
            continue
        if in_fence:
            continue
        level = 0
        title = ""
        if trimmed.startswith("## "):
            level = 2
            title = trimmed[3:].strip()
        elif trimmed.startswith("### "):
            level = 3
            title = trimmed[4:].strip()
        if level == 0 or not title:
            continue
        clean_title = strip_inline_markup_for_heading(title)
        base = heading_id(clean_title)
        hid = base
        if base:
            count = seen.get(base, 0)
            if count > 0:
                hid = f"{base}-{count}"
            seen[base] = count + 1
        raw.append((level, clean_title, hid, i))

    sections: list[Section] = []
    for idx, (level, title, hid, start) in enumerate(raw):
        end = len(lines)
        for j in range(idx + 1, len(raw)):
            if raw[j][0] <= level:
                end = raw[j][3]
                break
        content = "\n".join(lines[start:end]).strip()
        parts = content.split("\n", 1)
        body_after = parts[1] if len(parts) > 1 and parts[1].strip() else content
        sections.append(
            Section(
                level=level,
                title=title,
                id=hid,
                content=content,
                plain=strip_markdown(body_after),
            )
        )
    return sections


def strip_leading_h1(src: str) -> str:
    lines = src.split("\n")
    for i, line in enumerate(lines):
        trimmed = line.strip()
        if not trimmed:
            continue
        if trimmed.startswith("# "):
            return "\n".join(lines[i + 1 :]).lstrip("\n")
        break
    return src


def parse_catalog_go(catalog_path: Path) -> list[DocEntry]:
    """Parse catalogOrder entries from internal/docs/catalog.go."""
    src = catalog_path.read_text(encoding="utf-8")
    m = re.search(r"var\s+catalogOrder\s*=\s*\[\]Entry\s*\{(.*?)\n\}", src, re.S)
    if not m:
        raise RuntimeError(f"Could not find catalogOrder in {catalog_path}")
    block = m.group(1)

    entries: list[DocEntry] = []

    def read_str_field(body: str, name: str) -> str:
        fm = re.search(rf'\b{name}:\s*"((?:[^"\\]|\\.)*)"', body)
        if not fm:
            raise RuntimeError(f"Missing field {name} in catalog entry:\n{body}")
        return json.loads(f'"{fm.group(1)}"')

    def read_kw_field(body: str) -> list[str]:
        km = re.search(r"\bKeywords:\s*\[\]string\{([^}]*)\}", body, re.S)
        if not km:
            return []
        return [json.loads(f'"{s}"') for s in re.findall(r'"((?:[^"\\]|\\.)*)"', km.group(1))]

    # Scan top-level {...} struct literals inside catalogOrder (respecting nested []string{...} and strings)
    depth = 0
    in_str = False
    esc = False
    start = -1
    for i, ch in enumerate(block):
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == "{":
            if depth == 0:
                start = i + 1
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0 and start >= 0:
                body = block[start:i]
                start = -1
                if "Slug:" in body:
                    entries.append(
                        DocEntry(
                            slug=read_str_field(body, "Slug"),
                            file=read_str_field(body, "File"),
                            category=read_str_field(body, "Category"),
                            title=read_str_field(body, "Title"),
                            summary=read_str_field(body, "Summary"),
                            keywords=read_kw_field(body),
                        )
                    )

    if not entries:
        raise RuntimeError(f"No entries parsed from {catalog_path}")
    return entries


def normalize_slug(s: str) -> str:
    s = s.strip().lower()
    if s.startswith("/docs/"):
        s = s[len("/docs/") :]
    if s.startswith("docs/"):
        s = s[len("docs/") :]
    s = s.strip("/")
    if s.endswith(".md"):
        s = s[:-3]
    return s


# ---------- GFM Markdown Renderer ----------

def split_table_row(line: str) -> list[str]:
    """Split a GFM table row respecting backtick code spans and escaped pipes."""
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|") and not s.endswith("\\|"):
        s = s[:-1]

    cells: list[str] = []
    cur: list[str] = []
    in_code = False
    code_ticks = 0
    i = 0
    n = len(s)
    while i < n:
        ch = s[i]
        if ch == "\\" and i + 1 < n and s[i + 1] == "|" and not in_code:
            cur.append("|")
            i += 2
            continue
        if ch == "`":
            j = i
            while j < n and s[j] == "`":
                j += 1
            ticks = j - i
            cur.append(s[i:j])
            if not in_code:
                in_code = True
                code_ticks = ticks
            elif ticks == code_ticks:
                in_code = False
                code_ticks = 0
            i = j
            continue
        if ch == "|" and not in_code:
            cells.append("".join(cur).strip())
            cur = []
            i += 1
            continue
        cur.append(ch)
        i += 1
    cells.append("".join(cur).strip())
    return cells


def is_table_separator(line: str) -> list[str] | None:
    s = line.strip()
    if "|" not in s or "-" not in s:
        return None
    cells = split_table_row(s)
    if not cells:
        return None
    aligns: list[str] = []
    for c in cells:
        if not re.fullmatch(r":?-{3,}:?", c):
            return None
        if c.startswith(":") and c.endswith(":"):
            aligns.append("center")
        elif c.endswith(":"):
            aligns.append("right")
        elif c.startswith(":"):
            aligns.append("left")
        else:
            aligns.append("")
    return aligns


def render_inline(text: str, resolve_link: Callable[[str], str]) -> str:
    """Render inline GFM markdown safely to HTML."""
    placeholders: list[str] = []

    def stash(html_frag: str) -> str:
        idx = len(placeholders)
        placeholders.append(html_frag)
        return f"\x00PH{idx}\x00"

    # 1. Extract inline code spans (supporting multi-backtick spans)
    def repl_code(m: re.Match[str]) -> str:
        inner = m.group(2)
        if len(inner) >= 2 and inner.startswith(" ") and inner.endswith(" ") and inner.strip():
            inner = inner[1:-1]
        return stash(f"<code>{html.escape(inner, quote=False)}</code>")

    s = re.sub(r"(`+)(.+?)\1", repl_code, text)

    # 2. Extract markdown links [label](href)
    def replace_links(src: str) -> str:
        out: list[str] = []
        i = 0
        n = len(src)
        while i < n:
            if src[i] == "[":
                # Find matching ]
                depth = 1
                j = i + 1
                while j < n and depth > 0:
                    if src[j] == "[":
                        depth += 1
                    elif src[j] == "]":
                        depth -= 1
                    j += 1
                if depth == 0 and j < n and src[j] == "(":
                    # Find matching ) allowing balanced parens inside URL
                    pdepth = 1
                    k = j + 1
                    while k < n and pdepth > 0:
                        if src[k] == "(":
                            pdepth += 1
                        elif src[k] == ")":
                            pdepth -= 1
                        k += 1
                    if pdepth == 0:
                        label_raw = src[i + 1 : j - 1]
                        href_raw = src[j + 1 : k - 1].strip()
                        # Render inline formatting inside label (restore any stashed code spans first)
                        label_html = render_inline_text(label_raw, placeholders)
                        resolved = resolve_link(href_raw)
                        if resolved:
                            if resolved.startswith(("http://", "https://", "mailto:")):
                                attrs = f'href="{html.escape(resolved, quote=True)}" target="_blank" rel="noopener noreferrer"'
                            else:
                                attrs = f'href="{html.escape(resolved, quote=True)}"'
                            out.append(stash(f"<a {attrs}>{label_html}</a>"))
                        else:
                            out.append(stash(label_html))
                        i = k
                        continue
            out.append(src[i])
            i += 1
        return "".join(out)

    s = replace_links(s)

    # 3. Render remaining inline text (escaping, emphasis, autolinks)
    return render_inline_text(s, placeholders)


def render_inline_text(s: str, placeholders: list[str]) -> str:
    # Escape HTML first (placeholders use \x00PHn\x00 so they survive untouched)
    out = html.escape(s, quote=False)

    # Autolinks for bare https:// or http:// URLs
    def repl_autolink(m: re.Match[str]) -> str:
        url = m.group(1)
        trailing = ""
        while url and url[-1] in ".,;:!?)":
            if url[-1] == ")" and url.count("(") >= url.count(")"):
                break
            trailing = url[-1] + trailing
            url = url[:-1]
        href = html.escape(url, quote=True)
        return f'<a href="{href}" target="_blank" rel="noopener noreferrer">{url}</a>{trailing}'

    out = re.sub(r'(?<![">])(https?://[^\s<>\x00]+)', repl_autolink, out)

    # Bold **...** and __...__
    out = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", out)
    out = re.sub(r"(?<!\w)__(.+?)__(?!\w)", r"<strong>\1</strong>", out)

    # Strikethrough ~~...~~
    out = re.sub(r"~~(.+?)~~", r"<del>\1</del>", out)

    # Italic *...* and _..._ (word-boundary safe so snake_case is untouched)
    out = re.sub(r"(?<!\*)\*(?!\s)(.+?)(?<!\s)\*(?!\*)", r"<em>\1</em>", out)
    out = re.sub(r"(?<!\w)_(?!\s)(.+?)(?<!\s)_(?!\w)", r"<em>\1</em>", out)

    # Restore placeholders (may be nested if a code span sat inside a link label)
    for _ in range(3):
        if "\x00PH" not in out:
            break
        out = re.sub(r"\x00PH(\d+)\x00", lambda m: placeholders[int(m.group(1))], out)
    return out


LIST_ITEM_RE = re.compile(r"^( *)([-*+]|\d+\.)\s+(.*)$")
HEADING_RE = re.compile(r"^(#{1,6})\s+(.*)$")
HR_RE = re.compile(r"^\s*([-*_])(?:\s*\1){2,}\s*$")
NUM_CELL_RE = re.compile(r"^\$?\d[\d,]*(?:\.\d+)?%?$")


def render_markdown(src: str, resolve_link: Callable[[str], str]) -> str:
    """Render GFM markdown to clean HTML matching CastBot's internal/md/doc.go conventions."""
    lines = src.replace("\r\n", "\n").split("\n")
    seen_ids: dict[str, int] = {}

    def render_blocks(block_lines: list[str]) -> str:
        html_parts: list[str] = []
        i = 0
        n = len(block_lines)

        while i < n:
            line = block_lines[i]
            stripped = line.strip()

            if not stripped:
                i += 1
                continue

            # Fenced code block
            if stripped.startswith("```") or stripped.startswith("~~~"):
                fence_char = stripped[0]
                fence_len = len(stripped) - len(stripped.lstrip(fence_char))
                lang = stripped[fence_len:].strip().split()[0] if stripped[fence_len:].strip() else ""
                code_lines: list[str] = []
                i += 1
                while i < n:
                    s_end = block_lines[i].strip()
                    if s_end.startswith(fence_char * fence_len) and s_end.strip(fence_char) == "":
                        i += 1
                        break
                    code_lines.append(block_lines[i])
                    i += 1
                lang_label = html.escape(lang if lang else "code")
                code_body = html.escape("\n".join(code_lines), quote=False)
                code_cls = f' class="language-{html.escape(lang, quote=True)}"' if lang else ""
                html_parts.append(
                    '<div class="md-code">'
                    f'<div class="md-code-h"><span class="lang">{lang_label}</span>'
                    '<button class="copy" type="button" aria-label="Copy code">Copy</button></div>'
                    f"<pre><code{code_cls}>{code_body}</code></pre>"
                    "</div>"
                )
                continue

            # Horizontal rule
            if HR_RE.match(line):
                html_parts.append("<hr>")
                i += 1
                continue

            # Heading
            hm = HEADING_RE.match(stripped)
            if hm:
                level = len(hm.group(1))
                if level >= 5:
                    level = 4
                raw_text = hm.group(2).strip().rstrip("#").strip()
                inner = render_inline(raw_text, resolve_link)
                id_attr = ""
                if level in (2, 3):
                    base = heading_id(strip_inline_markup_for_heading(raw_text))
                    if base:
                        count = seen_ids.get(base, 0)
                        hid = f"{base}-{count}" if count > 0 else base
                        seen_ids[base] = count + 1
                        id_attr = f' id="{html.escape(hid, quote=True)}"'
                html_parts.append(f"<h{level}{id_attr}>{inner}</h{level}>")
                i += 1
                continue

            # Blockquote
            if stripped.startswith(">"):
                bq_lines: list[str] = []
                while i < n and block_lines[i].strip().startswith(">"):
                    q = block_lines[i].lstrip()
                    q = q[1:]
                    if q.startswith(" "):
                        q = q[1:]
                    bq_lines.append(q)
                    i += 1
                html_parts.append(f"<blockquote>{render_blocks(bq_lines)}</blockquote>")
                continue

            # GFM Table
            if "|" in line and i + 1 < n:
                aligns = is_table_separator(block_lines[i + 1])
                if aligns is not None:
                    headers = split_table_row(line)
                    i += 2
                    rows: list[list[str]] = []
                    while i < n and block_lines[i].strip() and "|" in block_lines[i]:
                        rows.append(split_table_row(block_lines[i]))
                        i += 1
                    ncols = max(len(headers), len(aligns))
                    headers += [""] * (ncols - len(headers))
                    aligns += [""] * (ncols - len(aligns))

                    thead_cells = []
                    for col_idx, cell in enumerate(headers):
                        cls = ' class="num"' if aligns[col_idx] == "right" else ""
                        thead_cells.append(f"<th{cls}>{render_inline(cell, resolve_link)}</th>")

                    tbody_rows = []
                    for row in rows:
                        row = row + [""] * (ncols - len(row))
                        tds = []
                        for col_idx, cell in enumerate(row[:ncols]):
                            is_num = aligns[col_idx] == "right" or bool(NUM_CELL_RE.match(cell.strip()))
                            cls = ' class="num"' if is_num else ""
                            tds.append(f"<td{cls}>{render_inline(cell, resolve_link)}</td>")
                        tbody_rows.append("<tr>" + "".join(tds) + "</tr>")

                    html_parts.append(
                        '<div class="md-table" tabindex="0"><table>'
                        "<thead><tr>" + "".join(thead_cells) + "</tr></thead>"
                        "<tbody>" + "".join(tbody_rows) + "</tbody>"
                        "</table></div>"
                    )
                    continue

            # List (ordered or unordered, supporting nested lists and continuations)
            lm = LIST_ITEM_RE.match(line)
            if lm:
                base_indent = len(lm.group(1))
                is_ordered = lm.group(2).endswith(".")
                start_num = int(lm.group(2)[:-1]) if is_ordered else 1
                items: list[list[str]] = []

                while i < n:
                    cur_line = block_lines[i]
                    cur_m = LIST_ITEM_RE.match(cur_line)
                    if cur_m and len(cur_m.group(1)) == base_indent and (cur_m.group(2).endswith(".") == is_ordered):
                        items.append([cur_m.group(3)])
                        i += 1
                        continue
                    if not cur_line.strip():
                        # Peek ahead: if next non-empty line continues this list or nests under it, keep going
                        j = i + 1
                        while j < n and not block_lines[j].strip():
                            j += 1
                        if j < n:
                            nxt = block_lines[j]
                            nxt_m = LIST_ITEM_RE.match(nxt)
                            nxt_indent = len(nxt) - len(nxt.lstrip(" "))
                            if nxt_indent > base_indent or (
                                nxt_m and len(nxt_m.group(1)) == base_indent and (nxt_m.group(2).endswith(".") == is_ordered)
                            ):
                                if items:
                                    items[-1].append("")
                                i += 1
                                continue
                        break
                    cur_indent = len(cur_line) - len(cur_line.lstrip(" "))
                    if cur_indent > base_indent:
                        # Dedent by at least 2 spaces (or up to base_indent + 3)
                        strip_n = min(cur_indent, base_indent + 3 if is_ordered else base_indent + 2)
                        items[-1].append(cur_line[strip_n:])
                        i += 1
                        continue
                    break

                tag = "ol" if is_ordered else "ul"
                start_attr = f' start="{start_num}"' if (is_ordered and start_num != 1) else ""
                li_html: list[str] = []
                for item_lines in items:
                    # Trim trailing blanks
                    while item_lines and not item_lines[-1].strip():
                        item_lines.pop()
                    # Check if item contains sub-lists or multiple paragraphs/blocks
                    has_nested_block = any(
                        not l.strip()
                        or LIST_ITEM_RE.match(l)
                        or l.strip().startswith(("```", "~~~", ">"))
                        for l in item_lines[1:]
                    )
                    if not has_nested_block:
                        joined = " ".join(l.strip() for l in item_lines if l.strip())
                        li_html.append(f"<li>{render_inline(joined, resolve_link)}</li>")
                    else:
                        # Separate leading inline text from trailing nested blocks
                        first_block_idx = len(item_lines)
                        for idx_l in range(1, len(item_lines)):
                            cand = item_lines[idx_l]
                            if (
                                not cand.strip()
                                or LIST_ITEM_RE.match(cand)
                                or cand.strip().startswith(("```", "~~~", ">"))
                            ):
                                first_block_idx = idx_l
                                break
                        lead_text = " ".join(l.strip() for l in item_lines[:first_block_idx] if l.strip())
                        rest_html = render_blocks(item_lines[first_block_idx:])
                        li_html.append(f"<li>{render_inline(lead_text, resolve_link)}{rest_html}</li>")
                html_parts.append(f"<{tag}{start_attr}>" + "".join(li_html) + f"</{tag}>")
                continue

            # Paragraph
            para_lines = [stripped]
            i += 1
            while i < n:
                nxt = block_lines[i]
                nxt_s = nxt.strip()
                if (
                    not nxt_s
                    or nxt_s.startswith(("```", "~~~", ">"))
                    or HEADING_RE.match(nxt_s)
                    or HR_RE.match(nxt)
                    or LIST_ITEM_RE.match(nxt)
                ):
                    break
                if "|" in nxt and i + 1 < n and is_table_separator(block_lines[i + 1]) is not None:
                    break
                para_lines.append(nxt_s)
                i += 1
            html_parts.append(f"<p>{render_inline(' '.join(para_lines), resolve_link)}</p>")

        return "\n".join(html_parts)

    return render_blocks(lines)


# ---------- HTML Template ----------

BRAND_SVG = (
    '<svg class="mark" viewBox="0 0 28 28" aria-hidden="true">'
    '<rect class="m-bg" width="28" height="28" rx="8"/>'
    '<path class="m-line" d="M7.5 20.5c0-7.2 5.8-13 13-13"/>'
    '<path class="m-line" d="M11.5 20.5c0-5 4-9 9-9"/>'
    '<circle class="m-dot" cx="20.5" cy="20.5" r="2.4"/>'
    "</svg>"
)

GITHUB_SVG = (
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
    '<path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"/>'
    "</svg>"
)


def doc_href(docs_root: str, slug: str) -> str:
    if slug == "overview":
        return docs_root
    return f"{docs_root}{slug}/"


def render_nav_groups(groups: list[tuple[str, list[DocEntry]]], active_slug: str, docs_root: str) -> str:
    parts: list[str] = []
    for cat_name, items in groups:
        lis = []
        for item in items:
            href = doc_href(docs_root, item.slug)
            on_attr = ' class="on" aria-current="page"' if item.slug == active_slug else ""
            lis.append(f'<li><a href="{html.escape(href, quote=True)}"{on_attr}>{html.escape(item.title)}</a></li>')
        parts.append(
            '<div class="docs-nav-group">'
            f'<h3 class="docs-nav-h">{html.escape(cat_name)}</h3>'
            f"<ul>{''.join(lis)}</ul>"
            "</div>"
        )
    return "\n".join(parts)


def render_page_html(
    doc: DocEntry,
    body_html: str,
    groups: list[tuple[str, list[DocEntry]]],
    prev_doc: DocEntry | None,
    next_doc: DocEntry | None,
    root_prefix: str,
    docs_root: str,
    canonical_url: str,
    total_guides: int,
) -> str:
    page_title = (
        "Documentation | castbot"
        if doc.slug == "overview"
        else f"{doc.title} | castbot Docs"
    )
    meta_desc = doc.summary or "Documentation for castbot, the open-source self-hosted control plane for Cast agents."
    nav_html = render_nav_groups(groups, doc.slug, docs_root)

    toc_items = [s for s in doc.sections if s.id]
    has_toc = len(toc_items) >= 2
    toc_list_html = "".join(
        f'<li{" class=\"sub\"" if s.level == 3 else ""}><a href="#{html.escape(s.id, quote=True)}">{html.escape(s.title)}</a></li>'
        for s in toc_items
    )

    toc_inline_html = (
        '<nav class="docs-toc-inline" aria-label="On this page">'
        '<div class="docs-toc-h">On this page</div>'
        f"<ul>{toc_list_html}</ul>"
        "</nav>"
        if has_toc
        else ""
    )

    toc_rail_html = (
        '<aside class="docs-toc-rail" aria-label="On this page">'
        '<div class="docs-toc-h">On this page</div>'
        f"<ul>{toc_list_html}</ul>"
        "</aside>"
        if has_toc
        else ""
    )

    pager_html = ""
    if prev_doc or next_doc:
        prev_card = (
            f'<a class="docs-pager-card prev" href="{html.escape(doc_href(docs_root, prev_doc.slug), quote=True)}">'
            f'<span class="k">Previous · {html.escape(prev_doc.category)}</span>'
            f'<span class="v">{html.escape(prev_doc.title)}</span></a>'
            if prev_doc
            else "<span></span>"
        )
        next_card = (
            f'<a class="docs-pager-card next" href="{html.escape(doc_href(docs_root, next_doc.slug), quote=True)}">'
            f'<span class="k">Next · {html.escape(next_doc.category)}</span>'
            f'<span class="v">{html.escape(next_doc.title)}</span></a>'
            if next_doc
            else ""
        )
        pager_html = f'<nav class="docs-pager" aria-label="Documentation pagination">{prev_card}{next_card}</nav>'

    layout_cls = "docs-layout" if has_toc else "docs-layout no-toc"
    source_url = f"{GITHUB_REPO}/blob/main/docs/{doc.file}"

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{html.escape(page_title)}</title>
  <meta name="description" content="{html.escape(meta_desc, quote=True)}">
  <meta property="og:title" content="{html.escape(page_title, quote=True)}">
  <meta property="og:description" content="{html.escape(meta_desc, quote=True)}">
  <meta property="og:type" content="article">
  <meta property="og:url" content="{html.escape(canonical_url, quote=True)}">
  <link rel="canonical" href="{html.escape(canonical_url, quote=True)}">
  <meta name="twitter:card" content="summary">
  <meta name="theme-color" content="#0d1214">
  <link rel="icon" type="image/svg+xml" href="{root_prefix}assets/favicon.svg">
  <link rel="stylesheet" href="{root_prefix}styles/tokens.css">
  <link rel="stylesheet" href="{root_prefix}styles/main.css">
  <link rel="stylesheet" href="{root_prefix}styles/docs.css">
  <script src="{root_prefix}scripts/theme.js"></script>
</head>
<body data-docs-root="{html.escape(docs_root, quote=True)}" data-doc-slug="{html.escape(doc.slug, quote=True)}">
  <a class="skip-link" href="#doc-content">Skip to documentation</a>
  <div class="bg-grid" aria-hidden="true"></div>

  <header class="nav">
    <div class="wrap nav-in">
      <a class="brand" href="{root_prefix}">
        {BRAND_SVG}
        <span><b>cast</b><span>bot</span></span>
      </a>
      <nav class="nav-links" aria-label="Primary">
        <a href="{root_prefix}#workspace">Workspace</a>
        <a href="{root_prefix}#security">Zero-trust vault</a>
        <a href="{root_prefix}#surfaces">Capabilities</a>
        <a href="{root_prefix}#runtime">Cast runtime</a>
        <a href="{root_prefix}#connections">Connections</a>
        <a href="{docs_root}" class="active" aria-current="page">Docs</a>
      </nav>
      <div class="nav-acts">
        <a class="btn ghost nav-act-gh" href="{GITHUB_REPO}" target="_blank" rel="noreferrer" aria-label="View castbot source code on GitHub">
          {GITHUB_SVG}
          GitHub
        </a>
        <button class="theme-btn" type="button" id="theme-toggle" aria-label="Toggle light and dark theme">
          <svg id="theme-ico" viewBox="0 0 24 24" aria-hidden="true"></svg>
          <span id="theme-lbl">Light</span>
        </button>
        <a class="btn pri nav-act-cta" href="{root_prefix}#install">Self-host</a>
        <button class="menu-btn" type="button" id="nav-menu-btn" aria-label="Open navigation menu" aria-expanded="false" aria-controls="nav-drawer">
          <svg class="ico-open" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
          <svg class="ico-close" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>
    </div>
    <nav class="nav-drawer" id="nav-drawer" aria-label="Mobile navigation" hidden>
      <div class="wrap nav-drawer-in">
        <a href="{root_prefix}#workspace">Workspace</a>
        <a href="{root_prefix}#security">Zero-trust vault</a>
        <a href="{root_prefix}#surfaces">Capabilities</a>
        <a href="{root_prefix}#runtime">Cast runtime</a>
        <a href="{root_prefix}#connections">Connections</a>
        <a href="{docs_root}" class="active" aria-current="page">Docs</a>
        <div class="nav-drawer-acts">
          <a class="btn" href="{GITHUB_REPO}" target="_blank" rel="noreferrer">GitHub</a>
          <a class="btn pri" href="{root_prefix}#install">Self-host</a>
        </div>
      </div>
    </nav>
  </header>

  <section class="docs-topbar">
    <div class="docs-wrap-outer">
      <div class="docs-topbar-in">
        <div class="docs-topbar-title">
          <span class="docs-kicker">Documentation · {total_guides} guides</span>
          <p class="docs-topbar-sub">Guides for every CastBot capability, setup method, connection, and agent skill.</p>
        </div>
        <form class="docs-search-form" id="docs-search-form" role="search">
          <div class="docs-search-inp">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>
            <input type="search" id="docs-search-input" name="q" placeholder="Search documentation..." aria-label="Search documentation" autocomplete="off">
            <button type="button" class="docs-search-clear" id="docs-search-clear" aria-label="Clear search" hidden>Clear</button>
            <kbd class="docs-search-kbd" aria-hidden="true">/</kbd>
          </div>
        </form>
      </div>
      <div id="docs-results" class="docs-results" hidden aria-live="polite"></div>
    </div>
  </section>

  <main class="docs-shell">
    <div class="docs-wrap-outer">
      <details class="docs-nav-mobile">
        <summary>Browse all topics ({total_guides} guides)</summary>
        <nav class="docs-nav-inner" aria-label="Documentation topics">
          {nav_html}
        </nav>
      </details>

      <div class="{layout_cls}">
        <nav class="docs-nav" aria-label="Documentation topics">
          {nav_html}
        </nav>

        <article class="docs-article" id="doc-content">
          <div class="docs-crumb">
            <a href="{docs_root}">Docs</a>
            <span aria-hidden="true">/</span>
            <span>{html.escape(doc.category)}</span>
          </div>
          <h1 class="docs-title">{html.escape(doc.title)}</h1>
          {f'<p class="docs-lead">{html.escape(doc.summary)}</p>' if doc.summary else ''}
          {toc_inline_html}
          <div class="md docs-md">
{body_html}
          </div>
          <div class="docs-meta-foot">
            <span>Synced from <a href="{html.escape(source_url, quote=True)}" target="_blank" rel="noreferrer">docs/{html.escape(doc.file)}</a> in castbot.</span>
            <a href="{GITHUB_REPO}/issues" target="_blank" rel="noreferrer">Report a doc issue</a>
          </div>
          {pager_html}
        </article>

        {toc_rail_html}
      </div>
    </div>
  </main>

  <footer>
    <div class="wrap foot-in">
      <div class="brand brand-sm">
        {BRAND_SVG}
        <span><b>cast</b><span>bot</span></span>
      </div>
      <div>Open-source Go + SQLite + htmx control plane for <a class="inline-tx-link" href="https://castagent.dev" target="_blank" rel="noreferrer">Cast agents</a>.</div>
      <div class="foot-links">
        <a class="inline-acc-bold" href="{GITHUB_REPO}" target="_blank" rel="noreferrer">GitHub</a>
        <a href="{docs_root}">Docs</a>
        <a href="{root_prefix}#workspace">Workspace</a>
        <a href="{root_prefix}#security">Vault</a>
        <a href="{root_prefix}#runtime">Cast runtime</a>
        <a href="{root_prefix}#install">Install</a>
      </div>
    </div>
  </footer>

  <script src="{root_prefix}scripts/docs.js" defer></script>
</body>
</html>
"""


def main() -> int:
    src_repo = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else (SITE_ROOT.parent / "castbot").resolve()
    catalog_path = src_repo / "internal" / "docs" / "catalog.go"
    docs_src_dir = src_repo / "docs"

    if not catalog_path.is_file():
        print(f"Error: catalog not found at {catalog_path}", file=sys.stderr)
        return 1

    entries = parse_catalog_go(catalog_path)
    by_slug: dict[str, DocEntry] = {}
    by_file: dict[str, DocEntry] = {}

    for entry in entries:
        md_path = docs_src_dir / entry.file
        if not md_path.is_file():
            print(f"Error: markdown file missing: {md_path}", file=sys.stderr)
            return 1
        raw = md_path.read_text(encoding="utf-8").replace("\r\n", "\n")
        entry.markdown = raw
        entry.plain = strip_markdown(raw)
        entry.sections = parse_sections(raw)
        by_slug[entry.slug] = entry
        by_file[entry.file.lower()] = entry

    # Build ordered category groups
    groups: list[tuple[str, list[DocEntry]]] = []
    group_map: dict[str, list[DocEntry]] = {}
    for entry in entries:
        if entry.category not in group_map:
            group_map[entry.category] = []
            groups.append((entry.category, group_map[entry.category]))
        group_map[entry.category].append(entry)

    # Validate & resolve helper
    broken_links: list[str] = []

    def make_resolver(cur_doc: DocEntry, docs_root: str) -> Callable[[str], str]:
        def resolve(href: str) -> str:
            h = href.strip()
            if not h:
                return ""
            if h.startswith(("http://", "https://", "mailto:")):
                return h
            if h.startswith("#"):
                anchor = heading_id(h[1:])
                if not anchor or not any(s.id == anchor for s in cur_doc.sections):
                    broken_links.append(f"{cur_doc.file}: broken local anchor {h!r}")
                    return ""
                return f"#{anchor}"

            file_part, sep, frag = h.partition("#")
            file_part = file_part.strip()
            base_dir = posixpath.dirname(cur_doc.file)
            joined = posixpath.normpath(posixpath.join(base_dir, file_part)).lstrip("./")
            target_doc = by_file.get(joined.lower())
            if target_doc is None:
                trimmed = joined[len("docs/") :] if joined.startswith("docs/") else joined
                target_doc = by_file.get(trimmed.lower()) or by_slug.get(normalize_slug(trimmed))
            if target_doc is None:
                broken_links.append(f"{cur_doc.file}: broken internal link {h!r}")
                return ""

            target_url = doc_href(docs_root, target_doc.slug)
            if sep and frag.strip():
                anchor = heading_id(frag)
                if not anchor or not any(s.id == anchor for s in target_doc.sections):
                    broken_links.append(f"{cur_doc.file}: broken anchor #{anchor} in {target_doc.file} (from {h!r})")
                    return target_url
                return f"{target_url}#{anchor}"
            return target_url

        return resolve

    # Prepare clean output directory
    out_dir = SITE_ROOT / "docs"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    total = len(entries)

    for idx, doc in enumerate(entries):
        prev_doc = entries[idx - 1] if idx > 0 else None
        next_doc = entries[idx + 1] if idx + 1 < total else None
        body_md = strip_leading_h1(doc.markdown)

        # Write /docs/<slug>/index.html
        slug_parts = doc.slug.split("/")
        depth = len(slug_parts)  # 1 for 'install', 2 for 'connections/slack'
        root_prefix = "../" * (depth + 1)
        docs_root = "../" * depth
        canonical = (
            f"{CANONICAL_ORIGIN}/docs/"
            if doc.slug == "overview"
            else f"{CANONICAL_ORIGIN}/docs/{doc.slug}/"
        )
        body_html = render_markdown(body_md, make_resolver(doc, docs_root))
        page_html = render_page_html(
            doc=doc,
            body_html=body_html,
            groups=groups,
            prev_doc=prev_doc,
            next_doc=next_doc,
            root_prefix=root_prefix,
            docs_root=docs_root,
            canonical_url=canonical,
            total_guides=total,
        )
        dest = out_dir.joinpath(*slug_parts) / "index.html"
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(page_html, encoding="utf-8")

        # Also write /docs/index.html for the overview page
        if doc.slug == "overview":
            root_prefix_home = "../"
            docs_root_home = "./"
            body_html_home = render_markdown(body_md, make_resolver(doc, docs_root_home))
            home_html = render_page_html(
                doc=doc,
                body_html=body_html_home,
                groups=groups,
                prev_doc=prev_doc,
                next_doc=next_doc,
                root_prefix=root_prefix_home,
                docs_root=docs_root_home,
                canonical_url=f"{CANONICAL_ORIGIN}/docs/",
                total_guides=total,
            )
            (out_dir / "index.html").write_text(home_html, encoding="utf-8")

    if broken_links:
        print("Error: broken internal documentation links detected:", file=sys.stderr)
        for err in broken_links:
            print(f"  - {err}", file=sys.stderr)
        return 1

    # Write docs/search-index.json
    search_index = [
        {
            "slug": d.slug,
            "title": d.title,
            "category": d.category,
            "summary": d.summary,
            "keywords": d.keywords,
            "plain": d.plain,
            "sections": [
                {
                    "level": s.level,
                    "title": s.title,
                    "id": s.id,
                    "plain": s.plain,
                }
                for s in d.sections
            ],
        }
        for d in entries
    ]
    (out_dir / "search-index.json").write_text(
        json.dumps(search_index, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    print(f"Synced {total} documentation pages + search index from {src_repo}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
