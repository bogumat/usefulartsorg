// Shared by the watch server and the local browser checks. Serve only built files.
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { extname, sep } from 'node:path';

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.zip': 'application/zip',
};

export async function serve({ directory = 'dist', port = 0, live = false } = {}) {
  const root = await realpath(directory);
  let revision = 0;
  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    try {
      const file = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (live && file === '/__revision') return response.end(String(revision));
      const path = await realpath(root + (file === '/' ? '/index.html' : file));
      if (!path.startsWith(root + sep)) throw Error('Outside build');
      const body = await readFile(path);
      response.setHeader('Content-Type', types[extname(path)] ?? 'application/octet-stream');
      if (live && extname(path) === '.html') {
        // Inject only into the development response, never the Pages artifact.
        const poll = '<script>setInterval(async()=>{' +
          'try { const r=await fetch("/__revision");if(r.ok && await r.text()!=="' +
          revision + '") location.reload() } catch {}},1000)</script>';
        return response.end(body.toString().replace('</body>', poll + '</body>'));
      }
      response.end(body);
    } catch { response.writeHead(404).end('Not found'); }
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return {
    origin: 'http://127.0.0.1:' + server.address().port + '/',
    reload() { revision++; },
    close() { server.close(); server.closeAllConnections(); },
  };
}
