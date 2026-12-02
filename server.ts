import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const MAGIC = 'LUSHI-ECRAN-1';

interface Session {
  host: WebSocket | null;
  viewers: Set<WebSocket>;
  width: number;
  height: number;
  lastFrame: string | null;
}

const sessions = new Map<string, Session>();

function getOrCreateSession(code: string): Session {
  let s = sessions.get(code);
  if (!s) {
    s = { host: null, viewers: new Set(), width: 360, height: 780, lastFrame: null };
    sessions.set(code, s);
  }
  return s;
}

function getLocalIps(): string[] {
  const ifaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const [name, addrs] of Object.entries(ifaces)) {
    if (!addrs) continue;
    if (name.startsWith('rmnet') || name.startsWith('ccmni') || name.startsWith('dummy')) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        ips.push(addr.address);
      }
    }
  }
  return ips;
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, magic: MAGIC });
  });

  app.get('/api/network-info', (_req, res) => {
    const ips = getLocalIps();
    res.json({
      ips: ips.length > 0 ? ips : ['192.168.43.1'],
      activeHosts: Array.from(sessions.entries())
        .filter(([, s]) => s.host !== null && s.host.readyState === WebSocket.OPEN)
        .map(([code]) => code),
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const role = url.searchParams.get('role');
    const code = (url.searchParams.get('code') || '192.168.43.1').trim();
    const session = getOrCreateSession(code);

    if (role === 'host') {
      if (session.host && session.host !== ws && session.host.readyState === WebSocket.OPEN) {
        session.host.close(1000, 'Replaced by new host');
      }
      session.host = ws;
      ws.send(JSON.stringify({ type: 'host_ready', magic: MAGIC, code, viewers: session.viewers.size }));

      for (const viewer of session.viewers) {
        if (viewer.readyState === WebSocket.OPEN) {
          viewer.send(JSON.stringify({ type: 'hello', magic: MAGIC, width: session.width, height: session.height }));
        }
      }

      ws.on('message', (raw) => {
        const str = raw.toString();
        try {
          const msg = JSON.parse(str);
          if (msg.type === 'resize') {
            session.width = msg.width;
            session.height = msg.height;
          } else if (msg.type === 'frame') {
            session.width = msg.width || session.width;
            session.height = msg.height || session.height;
            session.lastFrame = msg.data;
          }
          for (const viewer of session.viewers) {
            if (viewer.readyState === WebSocket.OPEN) {
              viewer.send(str);
            }
          }
        } catch {
          // ignore malformed messages
        }
      });

      ws.on('close', () => {
        if (session.host === ws) {
          session.host = null;
          session.lastFrame = null;
          for (const viewer of session.viewers) {
            if (viewer.readyState === WebSocket.OPEN) {
              viewer.send(JSON.stringify({ type: 'host_disconnected' }));
            }
          }
          if (session.viewers.size === 0) {
            sessions.delete(code);
          }
        }
      });
    } else if (role === 'viewer') {
      session.viewers.add(ws);
      if (session.host && session.host.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'hello', magic: MAGIC, width: session.width, height: session.height }));
        if (session.lastFrame) {
          ws.send(JSON.stringify({ type: 'frame', width: session.width, height: session.height, data: session.lastFrame }));
        }
        session.host.send(JSON.stringify({ type: 'viewer_count', count: session.viewers.size }));
      } else {
        ws.send(JSON.stringify({ type: 'waiting_for_host', code }));
      }

      ws.on('message', (raw) => {
        if (session.host && session.host.readyState === WebSocket.OPEN) {
          session.host.send(raw.toString());
        }
      });

      ws.on('close', () => {
        session.viewers.delete(ws);
        if (session.host && session.host.readyState === WebSocket.OPEN) {
          session.host.send(JSON.stringify({ type: 'viewer_count', count: session.viewers.size }));
        }
        if (!session.host && session.viewers.size === 0) {
          sessions.delete(code);
        }
      });
    } else {
      ws.close(1008, 'Unknown role');
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Lushi Écran server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
