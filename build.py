#!/usr/bin/env python3
"""
Cookbook Builder — Zero-dependency compiler for Rajesh's Personal Cookbook.

Reads all recipe Markdown files in ./recipes/*.md (ignoring files starting with '_'),
parses structured frontmatter and sections, and outputs:
  - data/recipes.js       (JS data bundle so index.html works over file:// with zero CORS issues)
  - TABLE_OF_CONTENTS.md  (Stratified by Cuisine -> Meals / Prep Items)
  - INDEX.md              (A-Z Recipe Index, Ingredient Index, Dietary & Tag Index)
"""

from __future__ import annotations

import json
import os
import re
import sys
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
RECIPES_DIR = ROOT / "recipes"
DATA_DIR = ROOT / "data"

COURSE_ORDER = [
    "Breakfast & Brunch",
    "Appetizers & Snacks",
    "Chaat & Street Food",
    "Salads",
    "Soups",
    "Mains",
    "Sides & Accompaniments",
    "Breads & Rice",
    "Desserts",
    "Beverages",
]

PREP_ORDER = [
    "Spice Blends & Masalas",
    "Chutneys & Sauces",
    "Pastes & Bases",
    "Stocks & Broths",
    "Pickles & Ferments",
    "Doughs & Batters",
    "Garnishes & Toppings",
]


def parse_scalar(raw: str) -> Any:
    val = raw.strip()
    if not val:
        return ""
    if (val.startswith('"') and val.endswith('"')) or (
        val.startswith("'") and val.endswith("'")
    ):
        return val[1:-1]
    low = val.lower()
    if low == "true":
        return True
    if low == "false":
        return False
    if low in ("null", "none", "~"):
        return None
    if re.fullmatch(r"-?\d+", val):
        return int(val)
    if re.fullmatch(r"-?\d+\.\d+", val):
        return float(val)
    return val


def parse_inline_list(raw: str) -> list[Any]:
    inner = raw.strip()[1:-1].strip()
    if not inner:
        return []
    items: list[Any] = []
    buf: list[str] = []
    in_quote: str | None = None
    for ch in inner:
        if in_quote:
            if ch == in_quote:
                in_quote = None
            else:
                buf.append(ch)
        else:
            if ch in ('"', "'"):
                in_quote = ch
            elif ch == ",":
                token = "".join(buf).strip()
                if token:
                    items.append(parse_scalar(token))
                buf = []
            else:
                buf.append(ch)
    token = "".join(buf).strip()
    if token:
        items.append(parse_scalar(token))
    return items


def parse_frontmatter(text: str) -> tuple[dict[str, Any], str]:
    match = re.match(r"^---\s*\r?\n(.*?)\r?\n---\s*\r?\n?(.*)$", text, re.DOTALL)
    if not match:
        return {}, text
    fm_block, body = match.group(1), match.group(2)
    meta: dict[str, Any] = {}
    current_parent_key: str | None = None

    for line in fm_block.splitlines():
        if not line.strip() or line.strip().startswith("#"):
            continue
        list_item = re.match(r"^\s*-\s+(.*)$", line)
        if list_item and current_parent_key is not None:
            if not isinstance(meta.get(current_parent_key), list):
                meta[current_parent_key] = []
            meta[current_parent_key].append(parse_scalar(list_item.group(1)))
            continue
        nested_kv = re.match(r"^\s+([A-Za-z0-9_-]+)\s*:\s*(.*)$", line)
        if nested_kv and current_parent_key is not None:
            if not isinstance(meta.get(current_parent_key), dict):
                meta[current_parent_key] = {}
            meta[current_parent_key][nested_kv.group(1).strip()] = parse_scalar(nested_kv.group(2))
            continue
        kv = re.match(r"^([A-Za-z0-9_-]+)\s*:\s*(.*)$", line)
        if kv:
            key = kv.group(1).strip()
            raw_val = kv.group(2).strip()
            if raw_val == "":
                meta[key] = []
                current_parent_key = key
            elif raw_val.startswith("[") and raw_val.endswith("]"):
                meta[key] = parse_inline_list(raw_val)
                current_parent_key = None
            else:
                meta[key] = parse_scalar(raw_val)
                current_parent_key = None

    return meta, body


def split_h2_sections(body: str) -> dict[str, str]:
    sections: dict[str, str] = {}
    current_name = "_intro"
    buf: list[str] = []
    for line in body.splitlines():
        h2 = re.match(r"^##\s+(.+?)\s*$", line)
        if h2:
            sections[current_name] = "\n".join(buf).strip()
            current_name = h2.group(1).strip().lower()
            buf = []
        else:
            buf.append(line)
    sections[current_name] = "\n".join(buf).strip()
    return sections


def parse_amount(raw: str) -> float | None:
    s = raw.strip()
    if not s:
        return None
    # Handle mixed fractions like "1 1/2"
    m = re.fullmatch(r"(\d+)\s+(\d+)/(\d+)", s)
    if m:
        return int(m.group(1)) + int(m.group(2)) / int(m.group(3))
    # Handle simple fractions like "1/2"
    m = re.fullmatch(r"(\d+)/(\d+)", s)
    if m:
        return int(m.group(1)) / int(m.group(2))
    # Handle decimals/integers
    if re.fullmatch(r"\d+(\.\d+)?", s):
        return float(s)
    return None


def parse_ingredients(section_text: str) -> list[dict[str, Any]]:
    groups: list[dict[str, Any]] = []
    current_group: dict[str, Any] = {"group": "", "items": []}

    for line in section_text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        h3 = re.match(r"^###\s+(.+)$", stripped)
        if h3:
            if current_group["items"] or current_group["group"]:
                groups.append(current_group)
            current_group = {"group": h3.group(1).strip(), "items": []}
            continue
        bullet = re.match(r"^[-*]\s+(.+)$", stripped)
        if not bullet:
            continue
        raw = bullet.group(1).strip()
        if "|" in raw:
            parts = [p.strip() for p in raw.split("|")]
            amt_raw = parts[0] if len(parts) > 0 else ""
            unit = parts[1] if len(parts) > 1 else ""
            item_name = parts[2] if len(parts) > 2 else ""
            note = ""
            jain_swap = ""
            for extra in parts[3:]:
                if extra.lower().startswith("jain:"):
                    jain_swap = extra[5:].strip()
                elif extra:
                    note = f"{note}; {extra}" if note else extra
            amt_num = parse_amount(amt_raw)
            current_group["items"].append(
                {
                    "amount": amt_num,
                    "amount_raw": amt_raw,
                    "unit": unit,
                    "item": item_name,
                    "note": note,
                    "jain_swap": jain_swap,
                    "scalable": amt_num is not None,
                }
            )
        else:
            current_group["items"].append(
                {
                    "amount": None,
                    "amount_raw": "",
                    "unit": "",
                    "item": raw,
                    "note": "",
                    "jain_swap": "",
                    "scalable": False,
                }
            )

    if current_group["items"]:
        groups.append(current_group)
    return groups


def parse_timer_seconds(timer_str: str) -> int:
    total = 0
    for val, unit in re.findall(r"(\d+)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)", timer_str.lower()):
        n = int(val)
        if unit.startswith("h"):
            total += n * 3600
        elif unit.startswith("m"):
            total += n * 60
        else:
            total += n
    return total


def parse_method(section_text: str) -> list[dict[str, Any]]:
    phases: list[dict[str, Any]] = []
    current_phase: dict[str, Any] = {"phase": "", "steps": []}

    for line in section_text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        h3 = re.match(r"^###\s+(.+)$", stripped)
        if h3:
            if current_phase["steps"] or current_phase["phase"]:
                phases.append(current_phase)
            current_phase = {"phase": h3.group(1).strip(), "steps": []}
            continue

        step_match = re.match(r"^\d+\.\s+(.+)$", stripped)
        if step_match:
            text = step_match.group(1).strip()
            timer_seconds = 0
            timer_label = ""
            timer_match = re.search(r"\{timer:\s*([^}]+)\}", text, re.IGNORECASE)
            if timer_match:
                timer_label = timer_match.group(1).strip()
                timer_seconds = parse_timer_seconds(timer_label)
                text = re.sub(r"\s*\{timer:\s*[^}]+\}", "", text, flags=re.IGNORECASE).strip()

            title = ""
            bold_lead = re.match(r"^\*\*([^*]+?):\*\*\s*(.+)$", text)
            if bold_lead:
                title = bold_lead.group(1).strip()
                text = bold_lead.group(2).strip()

            current_phase["steps"].append(
                {
                    "title": title,
                    "text": text,
                    "timer_seconds": timer_seconds,
                    "timer_label": timer_label,
                    "tips": [],
                }
            )
            continue

        tip_match = re.match(r"^>\s*(.+)$", stripped)
        if tip_match and current_phase["steps"]:
            tip_text = tip_match.group(1).strip()
            tip_text = re.sub(r"^\*\*(?:Chef'?s?\s*Tip|Tip|Note):\*\*\s*", "", tip_text, flags=re.IGNORECASE)
            current_phase["steps"][-1]["tips"].append(tip_text)
            continue

        # Continuation line for previous step
        if current_phase["steps"]:
            current_phase["steps"][-1]["text"] += " " + stripped

    if current_phase["steps"]:
        phases.append(current_phase)
    return phases


def parse_bullets(section_text: str) -> list[dict[str, str]]:
    entries: list[dict[str, str]] = []
    for line in section_text.splitlines():
        stripped = line.strip()
        m = re.match(r"^[-*]\s+(.+)$", stripped)
        if not m:
            continue
        raw = m.group(1).strip()
        bold = re.match(r"^\*\*([^*]+?):\*\*\s*(.+)$", raw)
        if bold:
            entries.append({"label": bold.group(1).strip(), "text": bold.group(2).strip()})
        else:
            entries.append({"label": "", "text": raw})
    return entries


def load_recipe(path: Path) -> dict[str, Any]:
    raw = path.read_text(encoding="utf-8")
    meta, body = parse_frontmatter(raw)
    sections = split_h2_sections(body)

    recipe_id = meta.get("id") or path.stem
    prep_time = int(meta.get("prep_time") or 0)
    cook_time = int(meta.get("cook_time") or 0)
    rest_time = int(meta.get("rest_time") or 0)
    total_time = int(meta.get("total_time") or (prep_time + cook_time + rest_time))

    dietary = meta.get("dietary") or []
    if isinstance(dietary, str):
        dietary = [dietary]

    tags = meta.get("tags") or []
    if isinstance(tags, str):
        tags = [tags]

    key_ingredients = meta.get("key_ingredients") or []
    if isinstance(key_ingredients, str):
        key_ingredients = [key_ingredients]

    related_prep = meta.get("related_prep") or []
    if isinstance(related_prep, str):
        related_prep = [related_prep]

    pairings = meta.get("pairings") or []
    if isinstance(pairings, str):
        pairings = [pairings]

    tested_dates = [str(d) for d in (meta.get("tested_dates") or [])]

    gallery = meta.get("gallery") or []
    if isinstance(gallery, str):
        gallery = [gallery]

    raw_nut = meta.get("nutrition")
    nutrition = None
    if isinstance(raw_nut, dict) and any(v not in (None, "") for v in raw_nut.values()):
        cal = raw_nut.get("calories")
        pro = raw_nut.get("protein_g")
        carbs = raw_nut.get("carbs_g")
        fiber = raw_nut.get("fiber_g")
        fat = raw_nut.get("fat_g")
        sodium = raw_nut.get("sodium_mg")
        net_carbs = raw_nut.get("net_carbs_g")
        if net_carbs is None and isinstance(carbs, (int, float)) and isinstance(fiber, (int, float)):
            nc = round(max(0.0, float(carbs) - float(fiber)), 1)
            net_carbs = int(nc) if nc.is_integer() else nc
        nutrition = {
            "calories": cal,
            "protein_g": pro,
            "carbs_g": carbs,
            "fiber_g": fiber,
            "net_carbs_g": net_carbs,
            "fat_g": fat,
            "sodium_mg": sodium,
            "note": raw_nut.get("note") or "",
        }

    return {
        "id": recipe_id,
        "file": f"recipes/{path.name}",
        "title": meta.get("title") or path.stem.replace("-", " ").title(),
        "subtitle": meta.get("subtitle") or "",
        "cuisine": meta.get("cuisine") or "Uncategorized",
        "subcuisine": meta.get("subcuisine") or "",
        "item_type": str(meta.get("item_type") or "meal").lower(),
        "category": meta.get("category") or "Mains",
        "dietary": dietary,
        "tags": tags,
        "spice_level": int(meta.get("spice_level") or 0),
        "prep_time": prep_time,
        "cook_time": cook_time,
        "rest_time": rest_time,
        "total_time": total_time,
        "servings": float(meta.get("servings") or 4),
        "servings_unit": meta.get("servings_unit") or "servings",
        "difficulty": meta.get("difficulty") or "Medium",
        "rating": int(meta.get("rating") or 5),
        "tested_dates": tested_dates,
        "source": meta.get("source") or "Nathani Family Kitchen",
        "image": meta.get("image") or "",
        "image_is_reference": bool(meta.get("image_is_reference", False)),
        "image_credit": meta.get("image_credit") or "",
        "gallery": gallery,
        "key_ingredients": key_ingredients,
        "related_prep": related_prep,
        "pairings": pairings,
        "nutrition": nutrition,
        "story": sections.get("story") or sections.get("_intro") or "",
        "ingredients": parse_ingredients(sections.get("ingredients", "")),
        "method": parse_method(sections.get("method", "") or sections.get("instructions", "")),
        "chefs_notes": parse_bullets(sections.get("chef's notes", "") or sections.get("chefs notes", "")),
        "dietary_adaptations": parse_bullets(
            sections.get("dietary & jain adaptations", "")
            or sections.get("jain & dietary adaptations", "")
            or sections.get("adaptations", "")
        ),
        "tasting_log": parse_bullets(
            sections.get("tried & tested log", "") or sections.get("tasting log", "")
        ),
    }


def dietary_badge_md(dietary: list[str]) -> str:
    badges = []
    for d in dietary:
        dl = d.lower()
        if dl == "veg":
            badges.append("🟢 Veg")
        elif dl in ("nv", "non-veg"):
            badges.append("🔴 NV")
        elif dl == "jain":
            badges.append("🟡 Jain")
        elif dl == "jain-adaptable":
            badges.append("✨ Jain-Adaptable")
        else:
            badges.append(f"`{d}`")
    return " · ".join(badges)


def sort_category_key(cat: str, item_type: str) -> tuple[int, str]:
    order = PREP_ORDER if item_type == "prep" else COURSE_ORDER
    try:
        return (order.index(cat), cat)
    except ValueError:
        return (len(order), cat)


def generate_toc_markdown(recipes: list[dict[str, Any]]) -> str:
    lines = [
        "# Nathani Family Recipes — Table of Contents",
        "",
        f"*Compiled automatically on {datetime.now().strftime('%B %d, %Y')} · {len(recipes)} tried & tested recipe(s)*",
        "",
        "**Legend:** 🟢 Veg (Vegetarian) · 🔴 NV (Non-Vegetarian) · 🟡 Jain · ✨ Jain-Adaptable",
        "",
        "---",
        "",
    ]

    if not recipes:
        lines.append("_No recipes added yet. Add a `.md` file to `recipes/` and run `python build.py`._")
        return "\n".join(lines) + "\n"

    by_cuisine: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in recipes:
        by_cuisine[r["cuisine"]].append(r)

    for cuisine in sorted(by_cuisine.keys()):
        c_recipes = by_cuisine[cuisine]
        lines.append(f"## {cuisine} ({len(c_recipes)})")
        lines.append("")

        meals = [r for r in c_recipes if r["item_type"] != "prep"]
        preps = [r for r in c_recipes if r["item_type"] == "prep"]

        if meals:
            lines.append("### Meals & Courses")
            lines.append("")
            by_cat: dict[str, list[dict[str, Any]]] = defaultdict(list)
            for r in meals:
                by_cat[r["category"]].append(r)
            for cat in sorted(by_cat.keys(), key=lambda c: sort_category_key(c, "meal")):
                lines.append(f"#### {cat}")
                for r in sorted(by_cat[cat], key=lambda x: x["title"].lower()):
                    badges = dietary_badge_md(r["dietary"])
                    time_str = f"{r['total_time']} min" if r["total_time"] else ""
                    nut = r.get("nutrition") or {}
                    cal_str = f"~{nut['calories']} kcal" if nut.get("calories") is not None else ""
                    sub = f" — *{r['subtitle']}*" if r["subtitle"] else ""
                    meta_bits = " | ".join(bit for bit in [badges, time_str, cal_str] if bit)
                    lines.append(f"- **[{r['title']}]({r['file']})**{sub}  \n  {meta_bits}")
                lines.append("")

        if preps:
            lines.append("### Prep & Pantry Foundations")
            lines.append("")
            by_cat = defaultdict(list)
            for r in preps:
                by_cat[r["category"]].append(r)
            for cat in sorted(by_cat.keys(), key=lambda c: sort_category_key(c, "prep")):
                lines.append(f"#### {cat}")
                for r in sorted(by_cat[cat], key=lambda x: x["title"].lower()):
                    badges = dietary_badge_md(r["dietary"])
                    time_str = f"{r['total_time']} min" if r["total_time"] else ""
                    nut = r.get("nutrition") or {}
                    cal_str = f"~{nut['calories']} kcal" if nut.get("calories") is not None else ""
                    meta_bits = " | ".join(bit for bit in [badges, time_str, cal_str] if bit)
                    lines.append(f"- **[{r['title']}]({r['file']})**  \n  {meta_bits}")
                lines.append("")

        lines.append("---")
        lines.append("")

    return "\n".join(lines).strip() + "\n"


def generate_index_markdown(recipes: list[dict[str, Any]]) -> str:
    lines = [
        "# Nathani Family Recipes — Complete Index",
        "",
        f"*Updated {datetime.now().strftime('%B %d, %Y')}*",
        "",
        "## A–Z Recipe Index",
        "",
    ]

    if not recipes:
        lines.append("_No recipes indexed yet._")
        return "\n".join(lines) + "\n"

    by_letter: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in sorted(recipes, key=lambda x: x["title"].lower()):
        letter = r["title"][0].upper() if r["title"] else "#"
        if not letter.isalpha():
            letter = "#"
        by_letter[letter].append(r)

    for letter in sorted(by_letter.keys()):
        lines.append(f"### {letter}")
        for r in by_letter[letter]:
            kind = "Prep" if r["item_type"] == "prep" else r["category"]
            lines.append(
                f"- [{r['title']}]({r['file']}) — *{r['cuisine']} · {kind}* ({dietary_badge_md(r['dietary'])})"
            )
        lines.append("")

    # Ingredient Index
    lines.extend(["---", "", "## Ingredient Index", ""])
    by_ing: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in recipes:
        for ing in r["key_ingredients"]:
            by_ing[ing.strip()].append(r)
    for ing in sorted(by_ing.keys(), key=lambda s: s.lower()):
        links = ", ".join(f"[{r['title']}]({r['file']})" for r in sorted(by_ing[ing], key=lambda x: x["title"].lower()))
        lines.append(f"- **{ing}**: {links}")

    # Dietary Index
    lines.extend(["", "---", "", "## Dietary Index", ""])
    by_diet: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in recipes:
        for d in r["dietary"]:
            by_diet[d].append(r)
    for diet in sorted(by_diet.keys()):
        links = ", ".join(f"[{r['title']}]({r['file']})" for r in sorted(by_diet[diet], key=lambda x: x["title"].lower()))
        lines.append(f"- **{diet}** ({len(by_diet[diet])}): {links}")

    # Tag Index
    lines.extend(["", "---", "", "## Tag Index", ""])
    by_tag: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in recipes:
        for t in r["tags"]:
            by_tag[t].append(r)
    for tag in sorted(by_tag.keys(), key=lambda s: s.lower()):
        links = ", ".join(f"[{r['title']}]({r['file']})" for r in sorted(by_tag[tag], key=lambda x: x["title"].lower()))
        lines.append(f"- **{tag}** ({len(by_tag[tag])}): {links}")

    return "\n".join(lines).strip() + "\n"


def main() -> int:
    RECIPES_DIR.mkdir(parents=True, exist_ok=True)
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    recipe_files = sorted(
        p for p in RECIPES_DIR.glob("*.md") if not p.name.startswith("_")
    )
    recipes = [load_recipe(p) for p in recipe_files]
    recipes.sort(key=lambda r: (r["cuisine"].lower(), r["item_type"], r["title"].lower()))

    payload = {
        "cookbook": {
            "title": "Nathani Family Recipes",
            "subtitle": "Tried & Tested Family Cookbook",
            "compiled_at": datetime.now().isoformat(timespec="seconds"),
            "course_order": COURSE_ORDER,
            "prep_order": PREP_ORDER,
        },
        "recipes": recipes,
    }

    js_output = (
        "// Auto-generated by build.py — edit Markdown files in recipes/ instead.\n"
        f"window.COOKBOOK_DATA = {json.dumps(payload, indent=2, ensure_ascii=False)};\n"
    )
    (DATA_DIR / "recipes.js").write_text(js_output, encoding="utf-8")
    (ROOT / "TABLE_OF_CONTENTS.md").write_text(generate_toc_markdown(recipes), encoding="utf-8")
    (ROOT / "INDEX.md").write_text(generate_index_markdown(recipes), encoding="utf-8")

    print(f"Compiled {len(recipes)} recipe(s) -> data/recipes.js, TABLE_OF_CONTENTS.md, INDEX.md")
    return 0


if __name__ == "__main__":
    sys.exit(main())
