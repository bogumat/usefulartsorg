import { useLayoutEffect, useRef, useState } from 'react';

// The two camera images share one canvas. Cut the foreground window out
// of the rear overlay too, so its crosshair cannot bleed through.
function overlap(rect, front) {
  const x = front.x - rect.x, y = front.y - rect.y;
  if (x >= rect.w || y >= rect.h || x + front.w <= 0 || y + front.h <= 0) return;
  return `path(evenodd, "M0 0h${rect.w}v${rect.h}h-${rect.w}Z M${x} ${y}h${front.w}v${front.h}h-${front.w}Z")`;
}

function Inset({ id, width, height, layout, redraw, select, children }) {
  const drag = useRef(null);
  const rect = layout.rect(id, width, height);
  const front = layout.front === id;
  const name = id === 'down' ? 'Down camera' : 'Up camera';
  const style = {
    left: rect.x, top: rect.y, width: rect.w, height: rect.h,
    zIndex: front ? 1 : 0,
    clipPath: front ? undefined : overlap(rect, layout.rect(layout.front, width, height)),
  };
  function raise() {
    if (layout.front === id) return;
    layout.front = id;
    redraw();
  }
  function start(e) {
    if (!e.isPrimary || e.button !== 0) return;
    const handle = e.target.closest('button, [data-corner]');
    if (!handle) return;
    handle.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, rect, corner: handle.dataset.corner, moved: false };
    raise();
  }
  function move(e) {
    const origin = drag.current;
    if (!origin || !e.target.hasPointerCapture(e.pointerId)) return;
    const dx = e.clientX - origin.x, dy = e.clientY - origin.y;
    if (!origin.moved && Math.hypot(dx, dy) < 4) return;
    origin.moved = true;
    layout.change(id, width, height, origin.rect, dx, dy, origin.corner);
    redraw();
  }
  function click(e) {
    if (e.target.closest('[data-corner]')) return;
    if (e.detail === 0 || !drag.current?.moved) select(name);
  }
  function keys(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const delta = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
    if (e.key === 'Home') layout.reset(id);
    else if (delta) layout.change(id, width, height, rect, ...delta, e.shiftKey ? 'se' : null);
    else return;
    e.preventDefault();
    redraw();
  }
  // Make the WebGL rectangle itself the focus and pointer target.
  return <button className="pnp-inset" style={style} onPointerDown={start} onPointerMove={move}
    aria-label={'Expand ' + name.toLowerCase()} title="Drag to move · Drag a corner to resize · Click to expand"
    data-compact={rect.w <= 245 || undefined} data-small={rect.w <= 160 || undefined}
    data-tiny={rect.w <= 106 || undefined}
    aria-describedby="pnp-feed-keys" onClick={click} onFocus={raise} onKeyDown={keys}>
    {children}
    {['nw', 'ne', 'sw', 'se'].map(corner =>
      <span key={corner} data-corner={corner} className={'pnp-resize ' + corner}
        title="Drag to resize · Double-click to reset" aria-hidden="true"
        onDoubleClick={() => { layout.reset(id); redraw(); }}/>)}
  </button>;
}

export function Insets({ layout, redraw, select, children }) {
  const frame = useRef(null);
  const [size, setSize] = useState(null);
  useLayoutEffect(() => {
    const el = frame.current;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return <div ref={frame} className="pnp-feeds" role="group" aria-label="Camera feeds">
    <span hidden id="pnp-feed-keys">Arrow keys move. Shift and arrows resize. Home restores the initial position and size.</span>
    {size && ['down', 'up'].map(id => <Inset key={id} {...{ id, layout, select, redraw, ...size }}>
      {children(id === 'down')}
    </Inset>)}
  </div>;
}
