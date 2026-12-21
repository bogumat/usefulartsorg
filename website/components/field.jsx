import { createRoot } from 'react-dom/client';
import { EvaHexField } from '../evangelion/hex-field';

// Only the live instrument needs React in the browser.
createRoot(document.getElementById('field')).render(
  <EvaHexField mode="operation" label={false} bands={false} frame={false}
    pointerTarget={document.querySelector('.catalogue')} />
);
