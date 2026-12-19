#!/bin/sh
# Vercel build: copy the site to dist/ and stamp every file reference with this
# deploy's version, so browsers (including Dock / Home Screen apps) can't keep
# running an old copy of the app's scripts and styles.
set -e
V=$(printf '%s' "${VERCEL_GIT_COMMIT_SHA:-$(date +%s)}" | cut -c1-8)
rm -rf dist
mkdir dist
for f in *; do [ "$f" = dist ] || cp -R "$f" dist/; done
sed -i "s/__V__/$V/g" dist/index.html dist/*.js
# The Sunday Team app gets its own page (/sunday) whose head already names the Sunday
# manifest and icons, so "Add to Home Screen" saves the Sunday app, not Facilities.
sed -e 's#href="/app.webmanifest"#href="/manifest-sunday.webmanifest"#' \
    -e 's#href="/app-icon.png"#href="/icons/sunday-apple-touch.png"#' \
    -e 's#href="/app-icon-192.png"#href="/icons/sunday-192.png"#' \
    -e 's#content="Facilities"#content="Sunday Team"#' \
    -e 's#<title>Facilities</title>#<title>Sunday Team</title>#' \
    dist/index.html > dist/sunday.html
grep -q manifest-sunday dist/sunday.html
# Facilities Leadership (/leadership): same idea, its own icon on the home screen.
sed -e 's#href="/app.webmanifest"#href="/manifest-leaders.webmanifest"#' \
    -e 's#href="/app-icon.png"#href="/icons/leaders-apple-touch.png"#' \
    -e 's#href="/app-icon-192.png"#href="/icons/leaders-192.png"#' \
    -e 's#content="Facilities"#content="Leadership"#' \
    -e 's#<title>Facilities</title>#<title>Leadership</title>#' \
    dist/index.html > dist/leadership.html
grep -q manifest-leaders dist/leadership.html
echo "Built version $V"
