import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { GameServer } from './src/server/GameServer.ts';
import { WeaponService } from './src/server/WeaponService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.use(express.json());

  const server = http.createServer(app);
  const weaponService = new WeaponService();
  const gameServer = new GameServer(server, weaponService);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', ...gameServer.getStats() });
  });

  app.get('/api/matchmaking/stats', (_req, res) => {
    res.json(gameServer.getStats());
  });

  app.get('/api/anticheat/report', (_req, res) => {
    res.json(gameServer.getLatestAntiCheatReport());
  });

  app.get('/api/weapons/catalog', (_req, res) => {
    res.json(weaponService.getCatalog());
  });

  app.get('/api/weapons/loadout/:playerId', (req, res) => {
    const record = weaponService.getPlayerLoadout(req.params.playerId);
    res.json(record);
  });

  app.put('/api/weapons/loadout/:playerId', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const record = weaponService.savePlayerLoadout(req.params.playerId, body);
    gameServer.updatePlayerLoadout(record.playerId, record.loadout);
    res.json(record);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      base: '/',
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const staticOpts = {
      setHeaders: (res: express.Response, filePath: string) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      },
    };
    app.use('/IRONSHARD', express.static(distDir, staticOpts));
    app.use(express.static(distDir, staticOpts));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`IRONSHARD Tactical Arena server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
