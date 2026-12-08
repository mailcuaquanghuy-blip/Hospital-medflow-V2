import type { IncomingMessage, ServerResponse } from 'http';
import express from 'express';
import { createExtensionApiRouter } from '../server/extensionApi';

const app = express();
const jsonParser = express.json({ limit: '1mb' });

// Normalize rewritten Vercel URL (/api/ext?__ext_path=admin/status -> /admin/status)
app.use((req, _res, next) => {
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, 'http://localhost');
  const rewrittenParts = parsed.searchParams.getAll('__ext_path');

  if (rewrittenParts.length > 0) {
    parsed.searchParams.delete('__ext_path');
    const cleanPath = rewrittenParts
      .map(part => part.replace(/^\/+|\/+$/g, ''))
      .filter(Boolean)
      .join('/');
    const qs = parsed.searchParams.toString();
    req.url = `/${cleanPath}${qs ? `?${qs}` : ''}`;
  } else if (parsed.pathname === '/api/ext' || parsed.pathname.startsWith('/api/ext/')) {
    const stripped = parsed.pathname.slice('/api/ext'.length) || '/';
    const qs = parsed.searchParams.toString();
    req.url = `${stripped.startsWith('/') ? stripped : `/${stripped}`}${qs ? `?${qs}` : ''}`;
  }

  next();
});

// Support both pre-parsed Vercel body objects and raw JSON streams
app.use((req: any, res, next) => {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      try {
        req.body = req.body ? JSON.parse(req.body) : {};
      } catch {
        return res.status(400).json({ ok: false, error: 'Dữ liệu JSON gửi lên không hợp lệ.' });
      }
    }
    return next();
  }
  return jsonParser(req, res, next);
});

app.use('/', createExtensionApiRouter());

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return app(req as any, res as any);
}
