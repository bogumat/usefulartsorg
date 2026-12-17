import './terrain.css';
import { EvaShell } from './evangelion/shell';
import { EvaStatusPlate } from './evangelion/sync/status-plate';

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

// The template stays in the static page so catalogue.js remains editable without a rebuild.
function MachineCard() {
  return <template id="card">
    <article className="machine eu-monolith-card">
      <div className="viewport">
        <canvas className="terrain" aria-hidden="true" />
        <span className="number eu-mono-num" aria-hidden="true" />
        <EvaStatusPlate className="mode" label="STILL" tone="neutral" live={false} />
        <div className="stage">
          <img alt="" loading="lazy" width="1200" height="900"/>
          <canvas aria-hidden="true" />
        </div>
      </div>
      <a className="label eu-mono-label">
        <span className="names"><span className="kind" /><span className="model" /></span>
        <span className="expand"><Icon path="M4 20 20 4M6 4h14v14"/></span>
      </a>
    </article>
  </template>;
}

export function Page() {
  return <html lang="en">
    <head>
      <meta charSet="utf-8"/>
      <meta name="viewport" content="width=device-width, initial-scale=1"/>
      <meta name="theme-color" content="#060405"/>
      <title>Useful Arts</title>
      <link rel="icon" href="./favicon.ico" sizes="16x16 32x32 48x48 64x64"/>
      <link rel="icon" href="./favicon.svg" type="image/svg+xml" sizes="any"/>
      <meta name="description" content="Useful arts: the skills and methods of practical subjects such as manufacture and craftsmanship."/>
      <link rel="stylesheet" href="./assets/eva.css"/>
      <link rel="stylesheet" href="./site.css"/>
    </head>
    <body>
      <EvaShell theme="original" postProcessing={false} className="catalogue">
        <div id="field" aria-hidden="true" />
        <main>
          <Definition />
          <section id="machines" className="wrap" aria-labelledby="machines-heading">
            <header className="gallery-head">
              <h2 id="machines-heading">Machines</h2>
              <div className="jp" lang="ja">工作機械</div>
              <div className="rail" />
              <span className="count" />
            </header>
            <div className="grid eu-card-grid" />
            <noscript>Enable JavaScript to view the machine collection.</noscript>
          </section>
        </main>
        <Footer />
        <MachineCard />
      </EvaShell>
      <script type="module" src="./gallery.js" />
      <script type="module" src="./assets/field.js" />
    </body>
  </html>;
}
