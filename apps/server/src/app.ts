import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { AppDatabase } from './db/index.js';
import { createApiRouter } from './routes/api.js';
import { createMcpHandler } from './mcp/server.js';

export function createApp(db: AppDatabase) {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(
    cors({
      origin: process.env.WEB_ORIGIN || 'http://localhost:3000',
    })
  );
  app.use(express.json({ limit: '1mb' }));

  // Commerce & Auth API
  app.use('/api', createApiRouter(db));

  // Remote Streamable HTTP MCP Endpoint (per-user Bearer token authenticated)
  app.all('/mcp', createMcpHandler(db));

  return app;
}
