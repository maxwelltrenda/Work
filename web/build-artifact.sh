#!/usr/bin/env bash
# Builds the Facilities app as ONE html file for the Claude artifact, from the same
# source as the website (web/). Inside Claude the page talks to the database through
# the person's "Mercy Culture Facilities" connector (connector.js); no keys or secrets
# are added here: config.js holds only the public project address and public key.
# Output: dist-artifact/facilities.html
set -euo pipefail
cd "$(dirname "$0")"
OUT=../dist-artifact
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
cp -r . "$TMP/src"
# The website adds ?v=<commit> to each file name; one bundled file needs none.
sed -i 's/?v=__V__//g' "$TMP"/src/*.js
mkdir -p "$OUT"
npx --yes esbuild@0.24.0 "$TMP/src/app.js" --bundle --format=esm --target=es2022 \
  --external:'https://*' --minify --legal-comments=none --log-level=warning --outfile="$TMP/app.js"
python3 - "$TMP" "$OUT/facilities.html" <<'PY'
import base64, re, sys
tmp, out = sys.argv[1], sys.argv[2]
src = f"{tmp}/src"
html = open(f"{src}/index.html").read()
css = open(f"{src}/style.css").read()
js = open(f"{tmp}/app.js").read().replace("</script", "<\\/script")
mark = "data:image/png;base64," + base64.b64encode(open(f"{src}/brand/mc-mark.png", "rb").read()).decode()
# Only the Facilities site lives in Claude.
html = re.sub(r"var forced = new URLSearchParams\(location.search\).get\('site'\);", "var forced = null;", html)
html = html.replace("var site = /^(facilities|events|media)$/.test(forced) ? forced\n        : /media/i.test(location.hostname) ? 'media' : /event/i.test(location.hostname) ? 'events' : 'facilities';", "var site = 'facilities';")
assert "var site = 'facilities';" in html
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
html = html.replace("<title>Facilities</title>", "<title>Mercy Culture Facilities</title>")
open(out, "w").write(html)
print(out, len(html) // 1024, "KB")
PY
