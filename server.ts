import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import { createAppServer } from './src/server/app.ts';
import { ensureAuthBootstrapState } from './src/server/auth/bootstrap.ts';
import { installConsoleCapture, installProcessErrorCapture } from './src/server/dev-log.ts';

installConsoleCapture();
installProcessErrorCapture();

async function startServer() {
  await ensureAuthBootstrapState();

  const { app, server } = createAppServer();

  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server },
        hmr: process.env['DISABLE_HMR'] !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(Number(process.env['PORT'] || 3000), process.env['HOST'] || '0.0.0.0', () => {
    console.log(
      `AprovaFoco server running on http://${process.env['HOST'] || '0.0.0.0'}:${process.env['PORT'] || 3000}`,
    );
  });
}

startServer().catch((error: unknown) => {
  console.error('Falha ao iniciar o servidor:', error);
  process.exit(1);
});
