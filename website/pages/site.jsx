import '../styles/terrain.css';
import '../styles/music.css';
import { EvaShell } from '../evangelion/shell';
import { EvaHexField } from '../evangelion/hex-field';
import { EvaStatusPlate } from '../evangelion/sync/status-plate';

function Icon({ path }) {
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2"><path d={path} /></svg>;
}

function Footer() {
  return <footer className="credits">
    <button type="button" popoverTarget="site-credits" aria-label="Site credits">
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.5"/>
        <path d="M12 10.5v7M12 6.5v2" stroke="currentColor" strokeWidth="2.3"/>
      </svg>
    </button>
    <div id="site-credits" popover="auto" className="eu-popover">
      <p><a href="https://github.com/bogumat/usefulartsorg/blob/main/CONTRIBUTING.md" target="_blank" rel="noopener noreferrer">Contribute a machine ↗</a></p>
      <p>made by <a href="https://matvey.contact/" target="_blank" rel="noopener noreferrer">matvey.contact</a></p>
      <p><a href="https://www.ff.bio/ui/evangelion" target="_blank" rel="noopener noreferrer">EVA-UI React components</a> by ff.bio</p>
    </div>
  </footer>;
}

function Definition() {
  return <section className="intro wrap" id="definition" aria-labelledby="title">
    <div className="jp" lang="ja">実用技術</div>
    <h1 id="title">Useful Arts</h1>
    <div className="pos">noun</div>
    <p className="def">the skills and methods of practical subjects such as manufacture and craftsmanship.</p>
    <a className="down" href="#machines" aria-label="View machines">
      <svg aria-hidden="true" width="28" height="32" viewBox="0 0 28 32" fill="currentColor">
        <path d="M12 0h4v24h4v-4h4v-4h4v6h-4v4h-4v4h-4v2h-4v-2H8v-4H4v-4H0v-6h4v4h4v4h4z"/>
      </svg>
    </a>
  </section>;
}

// The gallery fills this template from the generated catalogue.
function MachineCard() {
  return <template id="card">
    <article className="machine eu-monolith-card">
      <div className="viewport">
        <canvas className="terrain" aria-hidden="true" />
        <span className="number eu-mono-num" aria-hidden="true" />
        <EvaStatusPlate className="mode" label="STILL" tone="neutral" live={false} />
        <div className="stage">
          <img alt="" loading="lazy" decoding="async" width="1200" height="900"/>
          <canvas aria-hidden="true" />
        </div>
      </div>
      <a className="label eu-mono-label">
        <span className="names"><span className="kind" /><span className="model" /><span className="level" /></span>
        <span className="expand"><Icon path="M4 20 20 4M6 4h14v14"/></span>
      </a>
    </article>
  </template>;
}

function Music() {
  return <div className="music" hidden>
    <button type="button" aria-label="Play music" aria-describedby="track">
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
        <path d="M7 5 21 2v14a4 3 0 1 1-2-2.6V7L9 9.2V18a4 3 0 1 1-2-2.6Z"/>
        <path className="slash" d="M2 2l20 20" stroke="currentColor" strokeWidth="2"/>
      </svg>
    </button>
    <div id="track" role="tooltip">
      <strong>Neon Genesis Evangelion</strong>
      A Cruel Angel’s Thesis · 16-bit
    </div>
  </div>;
}

export function Page({ workshop = false }) {
  return <html lang="en-GB">
    <head>
      <meta charSet="utf-8"/>
      <meta name="viewport" content="width=device-width, initial-scale=1"/>
      <meta name="theme-color" content="#060405"/>
      <title>{workshop ? 'Workshop · Useful Arts' : 'Useful Arts'}</title>
      <script type="module" src="./music.js" data-loop="./assets/cruel-angels-thesis.mp3"
        data-preference="usefularts:music-muted"/>
      {/* On a cold workshop visit start the track before the heavy modules.
          A static preload would download it even for visitors who muted it. */}
      {workshop && <script>{`
        try {
          const { loop, preference } = document.querySelector('script[data-loop]').dataset;
          if (window.AudioContext && !document.hidden && localStorage.getItem(preference) !== 'true') {
            const link = document.createElement('link');
            link.rel = 'preload';
            link.as = 'fetch';
            link.crossOrigin = 'anonymous';
            link.fetchPriority = 'high';
            link.href = loop;
            document.head.append(link);
          }
        } catch {}
      `}</script>}
      <link rel="icon" href="./favicon.ico" sizes="16x16 32x32 48x48 64x64"/>
      <link rel="icon" href="./favicon.svg" type="image/svg+xml" sizes="any"/>
      <meta name="description" content="Useful arts: the skills and methods of practical subjects such as manufacture and craftsmanship."/>
      <link rel="stylesheet" href="./assets/eva.css"/>
      <link rel="stylesheet" id="site-style" href="./site.css" media={workshop ? 'not all' : 'all'}/>
      <link rel="stylesheet" id="shop-style" href="./workshop.css" media={workshop ? 'all' : 'not all'}/>
      {workshop ? <link rel="modulepreload" href="./assets/workshop.js"/> : <>
        <link rel="preload" href="./assets/fonts/newsreader-latin-700-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous"/>
        <link rel="modulepreload" href="./assets/field.js"/>
        <link rel="modulepreload" href="./assets/gallery.js"/>
      </>}
    </head>
    <body>
      <Music/>
      <div id="landing" hidden={workshop}>
        <EvaShell theme="original" postProcessing={false} className="catalogue">
          <div id="field" aria-hidden="true">
            {/* The canvas and the static shell share fieldDefaults in field-canvas.ts. */}
            <EvaHexField label={false} bands={false} frame={false} />
          </div>
          <main>
            <Definition />
            <section id="machines" className="wrap" aria-labelledby="machines-heading">
              <header className="gallery-head">
                <h2 id="machines-heading">Machines</h2>
                <div className="jp" lang="ja">工作機械</div>
                <div className="rail" />
              </header>
              <div className="grid eu-card-grid" />
              <noscript>Enable JavaScript to view the machine collection.</noscript>
            </section>
          </main>
          <Footer />
          <MachineCard />
        </EvaShell>
      </div>
      <div id="machine-page" className="eva-root" hidden={!workshop}>
        <main className="eu-shell workshop" data-theme="amber" data-halation="off" id="workshop">
          <a className="back" href="./#machines">← Machines</a>
          <noscript>Enable JavaScript to operate the machines.</noscript>
        </main>
      </div>
      <script type="module" src="./navigation.js" data-gallery="./assets/gallery.js"
        data-field="./assets/field.js" data-workshop="./assets/workshop.js" />
    </body>
  </html>;
}
