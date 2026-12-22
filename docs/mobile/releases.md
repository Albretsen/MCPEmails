# Two app versions at once

| | Where the code is | Rule |
| --- | --- | --- |
| In the stores or in review | The tag `mobile-v<version>-<build>` | Never changes |
| Next version | The `staging` branch, `apps/mobile` | All new app work goes here by pull request |

`apps/mobile/releases.json` lists every submitted build. `apps/mobile/app.json` holds the version being worked on.

## Server changes reach every installed app at once

The apps share one API. A change in `apps/web/src/lib/mobile` or `apps/web/app/api/mobile` goes live for people on old builds the moment it deploys. `apps/web/src/lib/mobile/released` holds each submitted build's own validation rules, and `npm run test:mobile-api` runs the server's answers through them. Add fields only when old builds ignore or accept them.

## Submit the next version

Start once the current version is approved and released. Uploading to Google Play production earlier replaces the version in review.

1. Merge to `staging` and test the staging app.
2. Pick the next build number. Tag the exact commit and push the tag: `git tag mobile-v0.2.0-12 && git push origin mobile-v0.2.0-12`.
3. Build from a clean checkout of that tag with [the production steps](production-release.md). The script refuses untagged or changed code and used numbers.
4. Upload with manual release on, and submit for review.
5. In one pull request, add the build to `releases.json`, copy its rules into `apps/web/src/lib/mobile/released`, and raise the version in `app.json` and `package.json`.

## Fix the version in review

Prefer a server fix. If the app itself must change, branch from its tag, raise the patch version if it was already approved (`0.1.1`), use the next free build number, and follow steps 2 to 5. Merge the fix into `staging` too.
