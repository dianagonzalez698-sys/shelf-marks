#!/usr/bin/env python3
"""Turn a Shelf Marks device backup into published site content.

A backup carries every picture inline as a base64 data URL, which is what
makes it one portable file and also what makes it far too heavy to serve. This
walks the whole backup, lifts every embedded image out into a real compressed
file under assets/published/, and writes what remains as data/published.json.

The replacement is deliberately a plain relative path written into the very
same field the data URL occupied. Every renderer in the app already feeds that
field straight to an <img src> or a CSS url(), and a relative path works there
exactly as a data URL did -- so none of the drawing code has to change.

Files are named by the hash of their contents, so re-publishing an unchanged
picture produces the identical filename and git records no change.

Usage:
    python3 tools/publish-data.py <backup.json> [--repo DIR] [--dry-run]
"""

import argparse
import base64
import hashlib
import io
import json
import os
import re
import shutil
import sys
import tempfile
from urllib.parse import unquote

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow is required: python3 -m pip install Pillow")

# Mirrors MAX_EDGE in js/assets.js, so published pictures are never larger
# than the app itself would have kept them.
MAX_EDGE = {
    "artwork": 1800,
    "photo": 1600,
    "cutout": 1800,
    "texture": 1200,
    "ornament": 700,
}
DEFAULT_MAX_EDGE = 1800

QUALITY_OPAQUE = 82
QUALITY_ALPHA = 85

OUT_IMAGES = os.path.join("assets", "published")
OUT_DATA = os.path.join("data", "published.json")
OUT_THEME = os.path.join("data", "published-theme.css")

DATA_URL_RE = re.compile(r"^data:image/([a-zA-Z0-9.+-]+)\s*;?\s*(base64)?,", re.I)


def decode_data_url(value):
    """(mime_subtype, raw_bytes) for an image data URL, or None."""
    match = DATA_URL_RE.match(value)
    if not match:
        return None
    subtype = match.group(1).lower()
    is_base64 = bool(match.group(2))
    payload = value[match.end():]
    try:
        if is_base64:
            # Tolerate whitespace and missing padding; exports have both.
            cleaned = re.sub(r"\s+", "", payload)
            cleaned += "=" * (-len(cleaned) % 4)
            raw = base64.b64decode(cleaned)
        else:
            raw = unquote(payload).encode("utf-8")
    except Exception:
        return None
    return subtype, raw


def has_transparency(img):
    """True when the image actually carries non-opaque pixels."""
    if img.mode not in ("RGBA", "LA", "PA"):
        if img.mode == "P" and "transparency" in img.info:
            return True
        return False
    alpha = img.getchannel("A")
    return alpha.getextrema()[0] < 255


def encode_image(raw, max_edge):
    """Compress to WebP. Returns (bytes, extension, note)."""
    img = Image.open(io.BytesIO(raw))
    # Note the format now: convert() and resize() both return a new image with
    # `format` set to None, and losing it here is how an untouched original
    # ends up written out as ".bin" and served as a non-image.
    orig_ext = guess_ext(img.format)

    # An animated image loses its animation if re-encoded frame-by-frame here;
    # keep the original bytes rather than silently flattening it.
    if getattr(img, "n_frames", 1) > 1:
        return raw, orig_ext, "kept animated original"

    img.load()
    alpha = has_transparency(img)
    img = img.convert("RGBA" if alpha else "RGB")

    note = ""
    long_edge = max(img.size)
    if long_edge > max_edge:
        scale = max_edge / long_edge
        new_size = (max(1, round(img.width * scale)), max(1, round(img.height * scale)))
        img = img.resize(new_size, Image.LANCZOS)
        note = f"resized {long_edge}->{max_edge}"

    buf = io.BytesIO()
    img.save(
        buf,
        format="WEBP",
        quality=QUALITY_ALPHA if alpha else QUALITY_OPAQUE,
        method=6,
    )
    out = buf.getvalue()

    # Compression is supposed to help; if WebP came out larger than the
    # original (small or already-optimised files do this), keep the original.
    if len(out) >= len(raw) and not note and orig_ext:
        return raw, orig_ext, "kept smaller original"

    return out, "webp", note


def guess_ext(fmt):
    return {
        "JPEG": "jpg", "PNG": "png", "WEBP": "webp",
        "GIF": "gif", "BMP": "bmp", "TIFF": "tiff", "AVIF": "avif",
    }.get((fmt or "").upper(), "")


class Extractor:
    def __init__(self, images_dir, dry_run=False):
        self.images_dir = images_dir
        self.dry_run = dry_run
        self.by_hash = {}       # content hash -> relative path
        self.written = []       # (path, bytes_in, bytes_out, note)
        self.failures = []      # (where, reason)
        self.bytes_in = 0
        self.bytes_out = 0

    def handle(self, value, kind, where):
        decoded = decode_data_url(value)
        if not decoded:
            return value
        subtype, raw = decoded
        self.bytes_in += len(value)

        digest = hashlib.sha256(raw).hexdigest()[:16]
        if digest in self.by_hash:
            return self.by_hash[digest]          # same picture used twice

        # SVG is already text and compresses as-is; PIL cannot open it.
        if subtype in ("svg+xml", "svg"):
            data, ext, note = raw, "svg", "svg passthrough"
        else:
            try:
                data, ext, note = encode_image(raw, MAX_EDGE.get(kind, DEFAULT_MAX_EDGE))
            except Exception as err:
                self.failures.append((where, str(err)))
                return value                      # leave it inline rather than lose it
        if not ext:
            # No recognised extension means no usable content type on Pages.
            self.failures.append((where, f"unrecognised image format '{subtype}'"))
            return value

        name = f"{digest}.{ext}"
        rel = f"./{OUT_IMAGES}/{name}".replace(os.sep, "/")
        if not self.dry_run:
            with open(os.path.join(self.images_dir, name), "wb") as fh:
                fh.write(data)
        self.by_hash[digest] = rel
        self.written.append((name, len(raw), len(data), note))
        self.bytes_out += len(data)
        return rel

    def walk(self, node, kind=None, where="$"):
        """Replace every image data URL anywhere in the structure.

        Walking generically rather than visiting known fields means a picture
        tucked into a theme token, a canvas item or a notebook body is caught
        too, without this script having to track the app's schema.
        """
        if isinstance(node, str):
            return self.handle(node, kind, where)
        if isinstance(node, list):
            return [self.walk(v, kind, f"{where}[{i}]") for i, v in enumerate(node)]
        if isinstance(node, dict):
            # An asset record states its own kind; use it for the size cap.
            own_kind = node.get("kind") if isinstance(node.get("kind"), str) else kind
            return {k: self.walk(v, own_kind, f"{where}.{k}") for k, v in node.items()}
        return node


def write_theme_css(path, theme):
    """Emit the published design tokens as an ordinary stylesheet.

    published.json arrives over fetch, which is a moment after first paint --
    long enough for a visitor to see the stock palette before the real one
    lands. A plain <link> is render-blocking, so writing the tokens here means
    the first thing painted is already Diana's design, with no flash.

    The light/dark choice rides along as --published-mode, which the inline
    script in index.html reads before deciding, so a visitor on a dark device
    still opens on the mode the journal was published in.
    """
    tokens = theme.get("tokens") or {}
    mode = theme.get("mode") or "system"
    lines = [
        "/* Generated by tools/publish-data.py -- do not edit by hand.",
        "   The published design, as a render-blocking stylesheet so the site",
        "   never paints the default palette first. */",
        ":root {",
        f"  --published-mode: {mode};",
    ]
    for key, value in sorted(tokens.items()):
        if not isinstance(key, str) or not key.startswith("--"):
            continue
        if not isinstance(value, str) or not value.strip():
            continue
        # These are design tokens from the owner's own theme editor, but they
        # are still interpolated into a stylesheet: keep anything that could
        # close the declaration or start a new rule out of the output.
        if any(c in value for c in "{};<>"):
            continue
        lines.append(f"  {key}: {value.strip()};")
    lines.append("}")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")
    return len(tokens)


# Explicit public fields for book metadata and word counts. Any future writing
# field is private unless deliberately added to this allowlist.
BOOK_FIELDS = set("id title author authors pages coverUrl coverId olKey firstPublishYear subjects dateFinished status dateStarted format isClassic isReread isTbr series tags shelves rating createdAt updatedAt customCoverAssetId previousFinishDate deleted".split())
WORD_FIELDS = set("id word label period image entries createdAt updatedAt deleted".split())
SETTINGS_FIELDS = set("id year annualGoal quarterGoals nonfictionTargetPct manualPeriodChecks customShelves collectionDesign updatedAt".split())
CHALLENGE_FIELDS = set("id name blurb preset editable custom filter window target bookmarks bookmarkPrefix bonusBookmark bookmarkTitles includeBooks excludeBooks cover archived updatedAt createdAt".split())
ASSET_FIELDS = set("id kind dataUrl w h bytes hasAlpha frameSlice trimmed addedAt updatedAt".split())
PRIVATE_SECTIONS = {"notebookFeature", "journalEntries"}
PUBLIC_PAGES = {"home", "directory", "books", "challenges", "challenge", "bookmarks", "collections", "words", "word", "book"}
PRIVATE_KEYS = {"notes", "review", "favoritequote", "journalartcaption", "journalartworkid", "journaldecorations", "worddescription", "notebook", "settingstextstyles", "draft", "drafts", "password", "secret", "token", "apikey", "private"}


def pick(row, fields):
    if not isinstance(row, dict):
        raise ValueError("Expected an object in the backup")
    return {k: v for k, v in row.items() if k in fields}


def scrub(node):
    if isinstance(node, dict):
        return {k: scrub(v) for k, v in node.items() if k.lower().replace('_', '').replace('-', '') not in PRIVATE_KEYS}
    if isinstance(node, list):
        return [scrub(v) for v in node]
    return node


def public_page(id):
    # Canvas records may prefix their page ID with canvas:.
    id = str(id or '').removeprefix('canvas:')
    if id.startswith('simple:'):
        return id[7:] in ('/', '/books', '/challenges', '/bookmarks', '/collections', '/words')
    return id.split(':', 1)[0] in PUBLIC_PAGES and not id.startswith('book:')


def referenced_strings(node):
    if isinstance(node, str):
        yield node
    elif isinstance(node, dict):
        for v in node.values():
            yield from referenced_strings(v)
    elif isinstance(node, list):
        for v in node:
            yield from referenced_strings(v)


def public_snapshot(backup):
    if backup.get('app') != 'shelf-marks' or not isinstance(backup.get('books'), list):
        raise ValueError('Not a valid Shelf Marks backup')
    result = {k: backup[k] for k in ('app', 'schema', 'exportedAt', 'year') if k in backup}
    result['publicPrivacyVersion'] = 1
    result['books'] = [pick(r, BOOK_FIELDS) for r in backup['books'] if not r.get('deleted')]
    result['words'] = [pick(r, WORD_FIELDS) for r in backup.get('words', []) if not r.get('deleted')]
    for row in result['words']:
        row['entries'] = [pick(e, {'bookId', 'count', 'title', 'author'}) for e in row.get('entries', [])]
    result['settings'] = pick(backup.get('settings') or {}, SETTINGS_FIELDS)
    result['challenges'] = [pick(r, CHALLENGE_FIELDS) for r in backup.get('challenges', [])]
    result['unlocks'] = [pick(r, {'id', 'earnedAt', 'unlockedAt', 'bookId', 'bookIds', 'updatedAt'}) for r in backup.get('unlocks', [])]
    result['images'] = [pick(r, {'id', 'dataUrl', 'updatedAt'}) for r in backup.get('images', [])]
    result['theme'] = pick(backup.get('theme') or {}, {'id', 'tokens', 'content', 'mode', 'updatedAt'})
    removed_sections = set()
    result['layouts'] = []
    for row in backup.get('layouts', []):
        if not public_page(row.get('id')):
            continue
        sections = []
        for sec in row.get('sections', []):
            if sec.get('type') in PRIVATE_SECTIONS or sec.get('visible') is False:
                removed_sections.add(sec.get('id'))
            else:
                sections.append(sec)
        result['layouts'].append({**row, 'sections': sections})
    result['canvas'] = [{**r, 'items': [i for i in r.get('items', []) if i.get('sectionId') not in removed_sections]} for r in backup.get('canvas', []) if public_page(r.get('id'))]
    result = scrub(result)
    # Only referenced public artwork is released. Private or unused picture
    # library images never get written to the public directory.
    refs = set(referenced_strings(result))
    result['assets'] = [pick(a, ASSET_FIELDS) for a in backup.get('assets', []) if a.get('id') in refs]
    return result


def verify_public_snapshot(source, public):
    """Fail if the generated copy has a private record or an unexpected asset."""
    if public.get('publicPrivacyVersion') != 1 or 'notebook' in public or 'settingsTextStyles' in public:
        raise ValueError('Privacy marker or private-record check failed')
    for row in public.get('books', []):
        if set(row) - BOOK_FIELDS:
            raise ValueError('Unexpected book field in public copy')
    for row in public.get('words', []):
        if set(row) - WORD_FIELDS:
            raise ValueError('Unexpected word field in public copy')
    if any(not public_page(r.get('id')) for key in ('layouts','canvas') for r in public.get(key, [])):
        raise ValueError('Private page in public copy')
    if any(sec.get('type') in PRIVATE_SECTIONS for row in public.get('layouts', []) for sec in row.get('sections', [])):
        raise ValueError('Private section in public copy')
    # Compare known private writing against all retained strings to catch an
    # accidental duplicate in a public section, as well as the normal fields.
    # Ignore short phrases that could legitimately be common public text.
    private = []
    for row in source.get('books', []):
        private.extend(row.get(k) for k in ('notes','review','favoriteQuote','journalArtCaption'))
    private.extend(row.get('note') for row in source.get('words', []))
    for row in source.get('notebook', []):
        private.extend(row.get(k) for k in ('title','body','text','notes','content'))
    visible_strings = [v for v in referenced_strings(public) if not v.startswith('data:image/')]
    normalized = [' '.join(v.split()) for v in visible_strings]
    for text in private:
        if not isinstance(text, str):
            continue
        value = ' '.join(text.split())
        if len(value) >= 30 and any(value in v for v in normalized):
            raise ValueError('A passage of private writing also appears in a public field. Remove that duplicate from the public design before publishing.')
    # Require every public reference to a source asset to have survived.
    public_without_assets = {k:v for k,v in public.items() if k != 'assets'}
    source_ids = {r.get('id') for r in source.get('assets', [])}
    expected_ids = source_ids.intersection(referenced_strings(public_without_assets))
    actual_ids = {r.get('id') for r in public.get('assets', [])}
    if actual_ids != expected_ids:
        raise ValueError('Public artwork reference check failed')


def count_reductions(current, candidate, keys=("books", "challenges", "unlocks", "words", "layouts", "canvas")):
    """Return public collection count decreases without assuming fixed totals."""
    reductions = {}
    for key in keys:
        old_rows = current.get(key, [])
        new_rows = candidate.get(key, [])
        if isinstance(old_rows, list) and isinstance(new_rows, list) and len(new_rows) < len(old_rows):
            reductions[key] = (len(old_rows), len(new_rows))
    return reductions


def replace_public_outputs(output_root, repo_root, paths=(OUT_IMAGES, OUT_DATA, OUT_THEME)):
    """Replace staged outputs and restore prior outputs if any move fails."""
    rollback_root = os.path.join(output_root, "__rollback__")
    os.makedirs(rollback_root, exist_ok=True)
    moved_old = []
    attempted_new = []
    try:
        for index, rel in enumerate(paths):
            dest = os.path.join(repo_root, rel)
            staged = os.path.join(output_root, rel)
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            previous = os.path.join(rollback_root, str(index))
            if os.path.exists(dest):
                shutil.move(dest, previous)
                moved_old.append((previous, dest))
            attempted_new.append(dest)
            shutil.move(staged, dest)
    except Exception:
        for dest in reversed(attempted_new):
            if os.path.isdir(dest):
                shutil.rmtree(dest)
            elif os.path.exists(dest):
                os.remove(dest)
        for previous, dest in reversed(moved_old):
            if os.path.exists(previous):
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                shutil.move(previous, dest)
        raise


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("backup")
    ap.add_argument("--repo", default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--allow-count-reduction", action="store_true",
                    help="allow public collection counts to decrease versus the currently published snapshot")
    args = ap.parse_args()

    with open(args.backup, "r", encoding="utf-8") as fh:
        backup = json.load(fh)

    if backup.get("app") not in (None, "shelf-marks"):
        sys.exit(f"That file is from '{backup.get('app')}', not Shelf Marks.")

    source = backup
    backup = public_snapshot(source)
    verify_public_snapshot(source, backup)
    print("Privacy check passed: private writing and private-only artwork excluded.")

    # Protect the live copy from an accidentally incomplete export. Intentional
    # deletions remain possible, but require an explicit command-line opt-in.
    current_path = os.path.join(args.repo, OUT_DATA)
    if os.path.isfile(current_path) and not args.allow_count_reduction:
        try:
            with open(current_path, "r", encoding="utf-8") as fh:
                current = json.load(fh)
        except Exception as err:
            sys.exit(f"ERROR: cannot verify the currently published snapshot: {err}")
        reductions = count_reductions(current, backup)
        if reductions:
            details = ", ".join(f"{key}: {old} -> {new}" for key, (old, new) in reductions.items())
            sys.exit("ERROR: public record counts would decrease (" + details +
                     "). Verify the export; if intentional, rerun with --allow-count-reduction.")

    # Generate into a temporary directory OUTSIDE the repository. Do not
    # replace the old files until all privacy and conversion checks pass.
    staging = tempfile.TemporaryDirectory(prefix='lit-public-')
    output_root = staging.name
    images_dir = os.path.join(output_root, OUT_IMAGES)
    data_path = os.path.join(output_root, OUT_DATA)

    # A fresh directory each time, so a picture deleted in the app stops being
    # served instead of lingering as an orphan file forever.
    if not args.dry_run:
        if os.path.isdir(images_dir):
            shutil.rmtree(images_dir)
        os.makedirs(images_dir, exist_ok=True)
        os.makedirs(os.path.dirname(data_path), exist_ok=True)

    ex = Extractor(images_dir, dry_run=args.dry_run)
    published = ex.walk(backup)

    published["publishedAt"] = __import__("datetime").datetime.now(
        __import__("datetime").timezone.utc
    ).isoformat()
    # Do not include the owner’s local backup filename.

    out_json = json.dumps(published, separators=(",", ":"), ensure_ascii=False)
    if not args.dry_run:
        with open(data_path, "w", encoding="utf-8") as fh:
            fh.write(out_json)
        write_theme_css(os.path.join(output_root, OUT_THEME), published.get("theme") or {})

    def mb(n):
        return f"{n / 1024 / 1024:.1f} MB"

    counts = {k: len(v) for k, v in published.items() if isinstance(v, list)}
    print(f"source backup      {mb(os.path.getsize(args.backup))}")
    print(f"images extracted   {len(ex.written)}  ({mb(ex.bytes_in)} inline -> {mb(ex.bytes_out)} on disk)")
    print(f"data/published.json{mb(len(out_json.encode('utf-8'))):>10}")
    print("records            " + ", ".join(f"{k}={v}" for k, v in sorted(counts.items()) if v))

    big = [w for w in ex.written if w[2] > 20 * 1024 * 1024]
    if big:
        print(f"\nWARNING {len(big)} file(s) over 20 MB:")
        for name, _, out, _ in big:
            print(f"  {name} {mb(out)}")
    if ex.failures:
        print(f"\n{len(ex.failures)} image(s) could not be converted and stayed inline:")
        for where, reason in ex.failures[:10]:
            print(f"  {where}: {reason}")

    if ex.failures:
        sys.exit("ERROR: image conversion incomplete; do not commit or push this output.")

    if ex.bytes_out > 900 * 1024 * 1024:
        sys.exit("\nERROR total image payload is near GitHub Pages' 1 GB site limit.")

    if not args.dry_run:
        extracted_paths = {v for v in referenced_strings(published) if v.startswith("./assets/published/")}
        actual_paths = {"./assets/published/" + name for name in os.listdir(images_dir)}
        if extracted_paths != actual_paths:
            sys.exit("ERROR: published image paths and generated files do not match.")
        replace_public_outputs(output_root, args.repo)
        print('Privacy-filtered public files generated. Review in a fresh public preview before pushing.')
    staging.cleanup()


if __name__ == "__main__":
    main()
