// Dev-only service worker for /_agenda-planner-preview.html: the invented
// household's portraits. The page asks for them where the app does
// (/api/v1/static/img/users/<id>); with no backend in the preview, this
// answers those requests with a drawn portrait per person. It is registered
// with the preview page as its scope, so it controls no other page; it still
// checks the page asking. Every other request goes to the network.

const PORTRAIT_PATH = /\/static\/img\/users\/([^/?]+)/;
const PREVIEW_PAGE = '/_agenda-planner-preview.html';
const COLORS = { mara: '#c2410c', theo: '#0f766e', june: '#7c3aed', owen: '#1d4ed8' };

function portrait(id) {
  const color = COLORS[id] || '#475569';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
    + `<rect width="64" height="64" fill="${color}"/>`
    + '<circle cx="32" cy="25" r="12" fill="#f5d0b5"/>'
    + '<path d="M12 62c2-14 10-20 20-20s18 6 20 20z" fill="#f5d0b5"/>'
    + '<path d="M19 24c0-10 6-15 13-15s13 5 13 15c-3-5-8-7-13-7s-10 2-13 7z" fill="#3b2a20"/></svg>';
}

async function fromPreview(event) {
  const client = await self.clients.get(event.clientId);
  return Boolean(client && new URL(client.url).pathname === PREVIEW_PAGE);
}

async function answer(event, id) {
  if (!(await fromPreview(event))) {
    return fetch(event.request);
  }
  return new Response(portrait(decodeURIComponent(id)), { headers: { 'Content-Type': 'image/svg+xml' } });
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const match = new URL(event.request.url).pathname.match(PORTRAIT_PATH);
  if (match) {
    event.respondWith(answer(event, match[1]));
  }
});
