#!/usr/bin/env bash
# Builds the Facilities app as ONE html file for the Claude artifact, from the same
# source as the website (web/). Inside Claude the page talks to the database through
# the person's "Mercy Culture Facilities" connector (connector.js); no keys or secrets
# are added here: config.js holds only the public project address and public key.
# Output: dist-artifact/facilities.html, or with "sunday": dist-artifact/sunday.html (the Sunday Team app).
set -euo pipefail
SITE=${1:-facilities}
case "$SITE" in facilities|sunday) ;; *) echo "site must be facilities or sunday" >&2; exit 1;; esac
cd "$(dirname "$0")"
OUT=../dist-artifact
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
cp -r . "$TMP/src"
# The website adds ?v=<commit> to each file name; one bundled file needs none.
sed -i 's/?v=__V__//g' "$TMP"/src/*.js
# Inside Claude the address can't say which app this is, so the build does.
if [ "$SITE" = sunday ]; then
  sed -i "s|^const SITE = (() => {$|const SITE = (() => { return 'sunday';|" "$TMP/src/app.js"
  grep -q "return 'sunday';" "$TMP/src/app.js"
fi
mkdir -p "$OUT"
npx --yes esbuild@0.24.0 "$TMP/src/app.js" --bundle --format=esm --target=es2022 \
  --external:'https://*' --minify --legal-comments=none --log-level=warning --outfile="$TMP/app.js"
python3 - "$TMP" "$OUT/$SITE.html" "$SITE" <<'PY'
import base64, re, sys
tmp, out, site = sys.argv[1], sys.argv[2], sys.argv[3]
src = f"{tmp}/src"
html = open(f"{src}/index.html").read()
css = open(f"{src}/style.css").read()
js = open(f"{tmp}/app.js").read().replace("</script", "<\\/script")
mark = "data:image/png;base64," + base64.b64encode(open(f"{src}/brand/mc-mark.png", "rb").read()).decode()
# One app per page in Claude.
html = re.sub(r"var forced = new URLSearchParams\(location.search\).get\('site'\);", "var forced = null;", html)
html = re.sub(r"var site = /\^\(facilities[^;]*;", f"var site = '{site}';", html, count=1)
assert f"var site = '{site}';" in html
# Files the website serves beside the page aren't there in Claude.
html = re.sub(r'\s*<link rel="(icon|apple-touch-icon|manifest)"[^>]*>', "", html)
html = html.replace('<link rel="stylesheet" href="style.css?v=__V__">', "<style>\n" + css + "\n</style>")
html = html.replace('<script type="module" src="app.js?v=__V__"></script>', '<script type="module">\n' + js + "\n</script>")
html = html.replace("/brand/mc-mark.png", mark)
js_marks = html.count("/brand/")
assert js_marks == 0, js_marks
# The artifact host wraps the page in its own doctype/html/head/body.
html = re.sub(r"<!doctype html>\s*<html[^>]*>\s*<head>\s*", "", html, flags=re.I)
html = re.sub(r"\s*</head>\s*<body>", "", html)
html = re.sub(r"\s*</body>\s*</html>\s*$", "\n", html)
html = re.sub(r"<title>[^<]*</title>", "<title>Mercy Culture Sunday Team</title>" if site == "sunday" else "<title>Mercy Culture Facilities</title>", html, count=1)
open(out, "w").write(html)
print(out, len(html) // 1024, "KB")
PY
