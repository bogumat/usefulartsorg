# Useful Arts

[Useful Arts](https://usefularts.org/) is a browser-based machine workshop. The
geometry, controls, sound, material removal and rigid body simulation run
locally. The models are illustrative and are unsuitable for setting up real machinery.

See [workshop controls](docs/simulation-api.md#workshop-controls) for camera
shortcuts, simulation pause, job controls, Undo and reset options.

## Run locally

Install Node.js 24, npm and Python 3. From the project root run

```sh
npm ci
npm run dev
```

Open [the workshop](http://127.0.0.1:8000/). Changes to source files rebuild and refresh the page automatically.
Use `npm start` for a single build and a plain local server. The server only exposes `dist/`. Each build replaces
this directory. Keep source changes outside it.

## Contribute

Start with the [contribution guide](CONTRIBUTING.md). A working inspection
model can be added entirely inside one machine directory.

| Directory | Responsibility |
| --- | --- |
| [engine](engine/) | Mechanics, physics, rendering, interactions, processes and reusable controls |
| [machines](machines/) | Geometry, posters, metadata, bindings, simulations, examples and tests |
| [website](website/) | Pages, gallery, workshop, navigation, styles, audio and EVA-UI |
| [tools](tools/) | Build, asset checks, model utilities and machine generator |
| [tests](tests/) | Cross-machine behaviour and catalogue tests |
| [docs](docs/) | [Architecture](docs/architecture.md), [machine creation](docs/creating-machines.md) and [simulation API](docs/simulation-api.md) |

## Check and publish

Run `npm run test:machine -- xtool-d1` for one package. For all local checks,
install Chrome and run `npx playwright-core install firefox` once, then
`npm run validate`. It starts its own temporary server. For a fast check
without browsers, run `npm test`, `npm run typecheck` and `npm run build`.
The [workflow](.github/workflows/pages.yml) runs these checks on pull requests,
saves screenshots and a downloadable preview, and publishes successful
builds on main to GitHub Pages at usefularts.org.

See [review builds](docs/previews.md) and [maintainer guidance](docs/maintainers.md).

## Licence

Original software is available under [MIT](LICENSE.md). Models, artwork,
sample jobs, audio and third-party components have [separate terms](NOTICE.md).
