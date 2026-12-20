import { useId, useState } from 'react';

export function ControlSection({ title, className = '', readout, actions, children, tooltip }) {
  const id = useId();
  const [open, setOpen] = useState(true);
  return <section className={className} data-collapsed={!open || undefined}>
    <div className="row section-title">
      <h2>
        <button type="button" className="section-toggle" title={tooltip} aria-expanded={open} aria-controls={id}
          aria-label={title} aria-describedby={readout ? id + '-info' : undefined}
          onClick={() => setOpen(value => !value)}>
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M4 1.5 8.5 6 4 10.5" stroke="currentColor" strokeWidth="1.8"/>
          </svg>
          <span className="section-name">{title}</span>
          {readout && <span id={id + '-info'} className="section-readout">{readout}</span>}
        </button>
      </h2>
      {actions && <div className="row section-actions" hidden={!open}>{actions}</div>}
    </div>
    {/* Keep file inputs, print workers and local control state alive while folded. */}
    <div id={id} hidden={!open}>{children}</div>
  </section>;
}
