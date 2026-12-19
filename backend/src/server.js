import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { connectDB } from './config/db.js';
import apiRouter from './routes/index.js';
import { getAllowedOrigins, isOriginAllowed } from './lib/security.js';

const app = express();
const PORT = process.env.PORT || 5050;
const allowedOrigins = getAllowedOrigins();

app.disable('x-powered-by');

// ---------------------------------------------------------------------------
// Security Headers & Middleware
// ---------------------------------------------------------------------------

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  next();
});

app.use(
  cors({
    origin: (origin, callback) => {
      if (isOriginAllowed(origin, allowedOrigins)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ limit: '15mb', extended: true }));

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

app.use('/api', apiRouter);

// 404 — unknown routes
app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// ---------------------------------------------------------------------------
// Central error handler
// ---------------------------------------------------------------------------

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const isProd = process.env.NODE_ENV === 'production';

  if (err.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid identifier format' });
  }

  console.error('[ERROR]', isProd ? err.message : err);
  const status = err.status ?? err.statusCode ?? 500;
  const message =
    status >= 500 && isProd
      ? 'Internal Server Error'
      : err.message || 'Internal Server Error';
  res.status(status).json({ error: message });
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function start() {
  await connectDB();
  app.listen(PORT, () => {
    console.log(`[SERVER] Kahani backend running on http://localhost:${PORT}`);
    console.log(`[SERVER] Health → http://localhost:${PORT}/api/health`);
    console.log(`[SERVER] DEMO_MODE = ${process.env.DEMO_MODE}`);
  });
}

start().catch((err) => {
  console.error('[FATAL] Could not start server:', err.message);
  process.exit(1);
});
