# Contributing to Useful Arts

You can improve an existing machine, add a model, animate controls or simulate
a process. Pick a [contribution level](docs/provenance.md). Check open issues
for the exact variant before starting a new model.

1. Fork the repository, create a branch and install dependencies with
   `npm ci` on Node.js 24. Run `npm run dev` for live reload.
2. Follow [Creating a machine](docs/creating-machines.md) or open an existing
   machine folder. Keep its implementation, examples and tests together.
   Reuse the [simulation API](docs/simulation-api.md) and shared controls.
3. Record editable inputs, authors, permissions, dimensions, sources and
   approximations in the machine README and `sources.json`. See the
   [modelling standards](docs/modelling-standards.md) and
   [accuracy guidelines](docs/accuracy-guidelines.md).
4. Run `npm run test:machine -- xtool-d1` with your machine ID. For the
   complete suite, install Google Chrome and run
   `npx playwright-core install firefox` once, then `npm run validate`.
   Python 3 is needed for the preview archive checks. On Linux use Xvfb
   when the machine has no display. Keep generated site files out of Git.
5. Open a pull request describing the starting state, operation and expected
   result. Include screenshots for visible changes and list all affected
   machines when modifying the shared engine.

The [checks](.github/workflows/pages.yml) exercise all registered machines.
To focus on one with the dev server running, use
`node tools/validation/operations.mjs http://127.0.0.1:8000/ unimat-3`.
For D1 imports and direct pickup, use `node tools/validation/laser.mjs`.

See [review builds](docs/previews.md) for downloadable site archives and
optional Cloudflare previews, and [maintainer guidance](docs/maintainers.md)
for review ownership and merging.

## Permissions

Contribute original software under the [MIT licence](LICENSE.md). Preserve
third-party notices. Only submit assets you have permission to share and
publish. State any separate terms for models, images, examples and audio in
the relevant machine folder. See [asset notices](NOTICE.md).
