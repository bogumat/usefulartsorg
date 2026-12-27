# Loading a machine

The gallery reads the generated catalogue. Opening a machine uses the
shared workshop, which may already be loaded, then imports the selected
rig's fingerprinted JavaScript module. An inspection-only model skips
the second step. The [registry](../tools/build/modules.js)
discovers the same definition and controls pair as the [catalogue](../tools/build/catalogue.js).
The viewer uses the definition's `asset`, which may differ from the gallery model.
The build uses that field for background downloads, falling back to the
catalogue ID for inspection-only models. It discovers each rig's scripts,
static dependencies and bundled workers from the build output. The download
queue skips shared files it has already fetched. Optional dynamic imports
such as upload parsers still load on demand.

No separate registration or loading configuration is needed. The build uses the
existing definition to select the session code. A custom `Model` supplies
`snapshot()` and `restore()`. A cutting `process` gets the shared stock session
and blank editor automatically.

Keep shared geometry utilities, components and processes outside individual
machine folders. The build rejects imports of a rig from another machine or
from shared code.

## Styles

Add ordinary CSS rules to `ui/styles.css` inside the machine folder. The
build picks up this optional file automatically. No JavaScript import is
needed. The build prefixes selectors with `:where([data-machine="…"])`
so the scope adds no specificity. The styles travel with the selected
machine and unmount when you leave it. Media queries and container queries
work inside this scope.

Use [workshop.css](../website/styles/workshop.css) for common controls.
Keep colours and type consistent by reusing workshop variables, for example

```css
.vice-gap { color: var(--eu-mint); font: 15px var(--eva-mono); }
```

## Workers

Use a relative import with the `?worker` suffix. The build bundles the
worker and fingerprints its contents, so two machine packages can use
the same source filename. Resolve the generated URL against the importing
module to support both direct links and gallery navigation.

```js
import path from '../simulation/decoder.js?worker';
const worker = new Worker(new URL(path, import.meta.url), { type: 'module' });
```

Terminate the worker on completion, failure and component cleanup. The
[P1P file picker](../machines/bambu-p1p/ui/print-file.jsx) is one example.
