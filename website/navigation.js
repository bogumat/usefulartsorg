// Keep the audio graph alive on internal navigation. The same two URLs also
// work as ordinary links, including direct visits and opening in another tab.
const landing = document.querySelector('#landing');
const workshop = document.querySelector('#machine-page');
const siteStyle = document.querySelector('#site-style');
const shopStyle = document.querySelector('#shop-style');
const modules = document.querySelector('script[data-workshop]').dataset;
let current, unmount;

async function showView() {
  const machine = location.pathname.endsWith('/machine.html');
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
    const { mountWorkshop } = await import(modules.workshop);
    if (current === request) unmount = mountWorkshop(new URLSearchParams(location.search).get('id'));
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
