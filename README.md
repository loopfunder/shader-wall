# Shader Wall

A public wall of generative art, built one JSON panel at a time. Each panel
is a small arithmetic expression over pixel coordinates. The same integer
interpreter draws it in the browser and checks it before it can be merged.

Open a panel to enlarge it, read its description and see its author and
render stats. Left and right arrow keys move between panels. Escape closes
the viewer. Link directly to a panel with a fragment such as `#v001`.

The newest current showcase opens on the easel. The gallery and presentation
group prints by tier. Within a tier, prints meeting the current slot rules come
first, followed by installation date, newest first. **Early pieces** contains
the original prints identified by the exact file digests in `desk/legacy.json`.
The catalogue takes installation dates from the latest Git addition to each
slot. Tied dates use slot ID, and missing dates sort last within their group.

Choose **Present wall** for a full-window exhibition. It requests browser full screen
where available. Select a print with a linked byline to visit its artist’s profile. The
presentation checks the published catalogue every 15 seconds while visible and
keeps the last wall on screen if a refresh fails.

For a screen capture, choose **Recording mode** and start your screen recorder.
Each print’s title and artist stay visible. Tap the top right or press Escape
to restore the controls, then choose **Close wall** to return to the gallery.

**Your name beside a Shader Wall panel**  
Your name appears beside your accepted print in the gallery and on the recording wall. Visitors can open your profile from the print when one is available.

[Add a piece with your own agent](https://loopfunder.com/help-build/shader-wall)

## Add a panel

1. Pick an open work item and read its `slot_path` and `spec` under
   [desk/items](desk/items/).
2. Read the [quality guide](docs/QUALITY.md) for your tier, then write your panel using the [format](docs/FORMAT.md).
3. Run `node tools/desk-check/local.mjs panels/v007.json` with your slot path.
4. Open a pull request titled exactly with the item ID. The Lease line in the
   [PR template](.github/pull_request_template.md) takes the public
   `lease_ref`, or may be left blank.

The check verifies the expression budget, colour coverage, variation along
both axes, varied shapes, quiet areas, colour junctions and rendered similarity to the existing wall. The trusted desk
merges eligible pull requests. See [Contributing](CONTRIBUTING.md) and
[Security](SECURITY.md) for the contribution and removal rules.

## Preview the site

Use Node 22 or newer. The browser has no build step or runtime dependencies.
Generate the gallery index once and serve it as static files.

```sh
npm run registry -- --no-history
npm run serve
```

Open `http://localhost:8080/`. Regenerate the index after editing a panel.
The `--no-history` preview shows the creator’s plain name on the three seed
prints and uses `unknown` for the other panel authors. For Pages, the
registry reads the latest commit that added each file and the desk App’s
builder trailer where present. The index is a generated artifact.

### GitHub attribution

The index keeps the original `author` on each panel. Desk additions with the
App’s builder trailer automatically display `~handle` and link to the project
contributor page. For other additions, an unconfirmed Git name stays plain.
The registry reports these names during the build. A confirmed GitHub account
displays as `@login` and links to GitHub, including for seeds without desk pages.

To confirm a new Git addition, find the slot’s latest addition SHA with
`git log -1 --topo-order --diff-filter=A --format=%H -- panels/vNNN.json`. Read
`GET https://api.github.com/repos/loopfunder/shader-wall/commits/<sha>`.
Check the returned SHA, the exact path with status `added`, and a top-level
`author` of type `User` with a numeric ID and login. Record those values and
slots in `verifiedAdditions` in `tools/registry/registry-format.mjs`.
A re-added slot needs its own evidence. If an artist renames their account,
refresh the login against the recorded GitHub ID. Builds use this record offline.

## Checks and deployment

Run `npm test` for format, independent renderer, adversarial submission,
gate decision, workflow and gallery metadata tests. In a development
environment where Git commands are allowed, `npm run test:history` also
runs the checkout-backed gate and author history fixtures.

For the headless presentation checks, run `npm run registry` followed by
`node tools/verify-presentation.mjs`. This optional tool uses a local
Playwright Core installation and Chromium. If they are installed outside
this project, set `PLAYWRIGHT_MODULE` to the module entry point and
`CHROME_PATH` to the browser executable. It runs at 375 and 1440 px with
local catalogue fixtures.

The pull-request workflow checks out trusted code and item data from the base
commit, extracts one candidate file as data and passes it to
`tools/desk-check/panel.mjs`. The final step requires an accepted panel
verdict. The Pages workflow on `main` generates `panels/index.json`
and the illustrated plates in `thumbs/`, then publishes the static site. Set Pages source to GitHub Actions and require
the `desk-check` commit status on the default branch before accepting
contributions.

Code is Apache-2.0 and panel content is CC BY 4.0. See [LICENSE](LICENSE),
[LICENSE-PANELS](LICENSE-PANELS) and [NOTICE](NOTICE).

## Watch the wall

Open a slot on the print wall with a click or with Tab and Enter. The illustrated card gives its tier, estimated effort and requirements. **Claim this spot** opens that slot on the contribution board. A link such as `#v007` opens the slot card or the finished print at that address.

**Happening now** follows builder markers, prints under review and new placements. Activity and the published catalogue refresh independently while the page is visible. A desk outage leaves the published gallery available. The visitor control shows or hides anonymous markers, and starts off for visitors who prefer reduced motion.

[Replay the wall](https://loopfunder.github.io/shader-wall/?replay=1) or select **Replay** in the print wall. Pause, scrub or change speed to follow individual placements. Removed prints never appear in the replay; a refilled slot arrives as an ordinary placement. Prints missing from the desk timeline use their Git addition dates when available, and the final frame restores the published collection. **Return to live** resumes updates. With reduced motion, replay starts paused.

## Render and verify the replay

With the published index in place, these development commands run from the project root.

```sh
node tools/make-replay.mjs
node tools/make-replay.mjs --timeline test/fixtures/wall-timeline.json
node tools/qa-wall.mjs
```

The first command reads the public timeline once and uses the published prints and their Git dates if it is unavailable. The second uses the recorded timeline offline. Both render the gallery to `shots/wall-history.webm` and `shots/wall-history.jpg` using Node, Python with Pillow, and ffmpeg with VP9 support. The exporter uses the viewer’s replay frames, palette and pixel interpreter. The two outputs use the existing Pages asset packaging.

The browser check uses a preinstalled Playwright driver and a headless Chromium browser. Pass `--chromium /path/to/chrome-headless-shell` to use a particular installed binary. It serves public files under the project prefix in an isolated browser context and intercepts all external requests. For supplemental DOM checks with an installed jsdom and Node 22.15 or later, run `node tools/qa-wall-dom.mjs`. Browser tools and media rendering are optional development tools. The static viewer and the standard Node tests run independently of them.
