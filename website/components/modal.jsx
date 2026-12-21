import { useEffect, useRef } from 'react';

export function Modal({ title, children, close }) {
  const ref = useRef();
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog ref={ref} aria-label={title} onClose={close}
    onClick={e => { if (e.target === ref.current) close(); }}>
    <div className="sheet">
      <div className="row section-title"><h2>{title}</h2><button onClick={close} aria-label="Close">×</button></div>
      {children}
    </div>
  </dialog>;
}
