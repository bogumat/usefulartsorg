// Keep the audio graph alive on internal navigation. The same two URLs also
// work as ordinary links, including direct visits and opening in another tab.
const landing = document.querySelector('#landing');
const workshop = document.querySelector('#machine-page');
const siteStyle = document.querySelector('#site-style');
const shopStyle = document.querySelector('#shop-style');
const modules = document.querySelector('script[data-workshop]').dataset;
let current, unmount;

// Keep an ordinary way back even if the shared workshop or a rig fails to
// download. A full retry gets fresh entry URLs after a Pages deployment.
function workshopMessage(failed = false) {
  const bar = document.createElement('header');
  bar.className = 'topbar';
  const back = document.createElement('a');
  back.className = 'back';
  back.href = './#machines';
  back.textContent = '← Machines';
  const status = document.createElement('span');
  status.setAttribute('role', failed ? 'alert' : 'status');
  status.textContent = failed ? 'Could not load this machine.' : 'Loading workshop…';
  bar.append(back, status);
  if (failed) {
    const retry = document.createElement('button');
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => location.reload());
    bar.append(retry);
  }
  document.getElementById('workshop').replaceChildren(bar);
}

// Start the selected rig alongside the shared workshop. On a direct visit
// there is no gallery preview that might already be loading this model.
async function loadRig(id, request, initial) {
  const { workshops } = await import(modules.registry);
  const entry = workshops.get(id);
  if (!entry || current !== request) return;
  if (initial) {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'fetch';
    link.crossOrigin = 'anonymous'; // Match GLTFLoader's same-origin credentials.
    link.fetchPriority = 'low';
    link.href = entry.model;
    document.head.append(link);
  }
  return entry.load?.();
}

async function showView() {
  const machine = /\/machine(?:\.html)?$/.test(location.pathname);
  const view = machine ? location.pathname + location.search : 'catalogue';
  if (current?.view === view) return;
  const initial = !current;
  // An earlier import can still be pending after a quick Back and Forward.
  const request = { view };
  current = request;
  unmount?.();
  unmount = null;
  landing.hidden = machine;
  workshop.hidden = !machine;
  siteStyle.media = machine ? 'not all' : 'all';
  shopStyle.media = machine ? 'all' : 'not all';
  document.title = machine ? 'Workshop · Useful Arts' : 'Useful Arts';
  if (!initial) {
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (!machine && location.hash === '#machines') {
      document.getElementById('machines').scrollIntoView({ behavior: 'instant' });
    }
  }
  if (machine) {
    workshopMessage();
    try {
      const id = new URLSearchParams(location.search).get('id');
      const [{ mountWorkshop }, rig] = await Promise.all([import(modules.workshop), loadRig(id, request, initial)]);
      if (current === request) unmount = mountWorkshop(id, rig);
    } catch (error) {
      if (current !== request) return;
      console.error(error);
      workshopMessage(true);
    }
  } else {
    await Promise.all([import(modules.gallery), import(modules.field)]);
  }
}

document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  const link = event.target.closest('.machine a.label, #workshop a.back');
  if (!link || link.target || link.origin !== location.origin) return;
  event.preventDefault();
  history.pushState(null, '', link.href);
  showView();
});
window.addEventListener('popstate', showView);
showView();
