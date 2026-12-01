# Shader Wall

A public wall of generative art, built one JSON panel at a time. Each panel
is a small arithmetic expression over pixel coordinates. The same integer
interpreter draws it in the browser and checks it before it can be merged.

Open a panel to enlarge it, read its description and see its author and
render stats. Left and right arrow keys move between panels. Escape closes
the viewer. Link directly to a panel with a fragment such as `#v001`.

Choose **Present wall** for a full-window exhibition. It requests browser full screen
where available. Select a credited print to visit its contributor page. The
presentation checks the published catalogue every 15 seconds while visible and
keeps the last wall on screen if a refresh fails.

For a screen capture, choose **Recording mode** and start your screen recorder.
The print titles and credits stay visible. Tap the top right or press Escape
to restore the controls, then choose **Close wall** to return to the gallery.

**Your name beside a Shader Wall panel**  
The gallery shows your public handle beside the accepted panel when visitors open the picture it draws. The credit stays with that panel and appears on your contributor page.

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
The `--no-history` preview mode gives the three seeds creator credit and uses
`unknown` for other contributions. The Pages workflow generates the real
index from the commit that most recently added each file, using the same
attribution rules as the desk. The index is a generated artifact.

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
