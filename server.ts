import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import apiRouter from './server/api';
import { quizWsServer } from './server/websocket';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const HOST = '0.0.0.0';

  // Middlewares
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));

  // Health check
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'Quiz Realtime LAN Server',
      timestamp: Date.now(),
    });
  });

  // API Routes FIRST
  app.use('/api', apiRouter);

  // 404 Handler for any unmatched /api route - strictly return JSON 404, never HTML
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      success: false,
      error: `API endpoint không tồn tại: ${req.method} ${req.originalUrl || req.url}`,
      code: 'API_ENDPOINT_NOT_FOUND',
    });
  });

  // Error Handler for /api routes - strictly return JSON error
  app.use('/api', (err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[API SERVER ERROR]', err);
    res.status(err.status || 500).json({
      success: false,
      error: err.message || 'Lỗi xử lý yêu cầu phía máy chủ',
      code: err.code || 'INTERNAL_SERVER_ERROR',
    });
  });

  const server = http.createServer(app);

  // Initialize WebSocket server attached to HTTP server
  quizWsServer.init(server);

  // Vite integration
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    // Ensure Vite only handles non-API requests so /api is never served index.html
    app.use((req, res, next) => {
      if (req.path.startsWith('/api')) {
        return next();
      }
      vite.middlewares(req, res, next);
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api')) {
        return res.status(404).json({
          success: false,
          error: `API endpoint không tồn tại: ${req.method} ${req.originalUrl || req.url}`,
          code: 'API_ENDPOINT_NOT_FOUND',
        });
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, HOST, () => {
    console.log(`[LAN QUIZ SERVER] Server running on http://${HOST}:${PORT}`);
    console.log(`[LAN QUIZ SERVER] WebSocket endpoint ready at ws://${HOST}:${PORT}/ws`);
  });
}

startServer().catch((err) => {
  console.error('[LAN QUIZ SERVER] Failed to start server:', err);
  process.exit(1);
});
