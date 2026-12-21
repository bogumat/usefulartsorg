# Contributing to Useful Arts

You can contribute an inspection model, articulate an assembly, simulate a
process, or correct the geometry or behaviour of an existing machine.
For a new machine, check open issues for work in progress and identify
the exact model and variant.

1. Fork the repository, create a branch and run `npm ci`.
2. Follow [Creating a machine](docs/creating-machines.md) or open the
   existing machine folder. Keep model-specific changes and tests together.
   For an operable machine, declare its [capabilities](docs/simulation-api.md#capabilities)
   and reuse the workshop controls. Keep job behaviour and interlocks in the model.
3. Record sources, permissions, measured values and approximations in the
   machine README. Include the editable model or generation script if available.
4. Run `npm test`, then `npm start`. Check a full rotation, direct navigation,
   the starting pose, travel limits and a sample operation where applicable.
   Run `npm run test:browser` while the local server is running.
5. Open a pull request with reproduction steps. Explain any shared engine
   change and which other models it affects. Generated site files stay out of Git.

For shared controls, run `node tools/validation/operations.mjs` against the
local server. It checks pause, Help, reset and [Undo](docs/simulation-api.md#workshop-controls)
on all four machines. To test just one, pass the server URL and ID, e.g.
`node tools/validation/operations.mjs http://127.0.0.1:8000/ unimat-3`.
For the D1 file picker, microSD card and direct pickup, run
`node tools/validation/laser.mjs`.
Also pause mid-operation, move the camera and open Help. Check that the
job stays frozen until you resume it.

Reviewers can download the site-preview artifact from the checks, extract
it and serve the extracted directory with `python3 -m http.server 8000 --bind 127.0.0.1`.
The workshop-screenshots artifact includes the visible controls for each machine.
Only the main branch can publish the production site.

See [modelling standards](docs/modelling-standards.md),
[accuracy guidelines](docs/accuracy-guidelines.md) and [licensing](LICENSE.md).
