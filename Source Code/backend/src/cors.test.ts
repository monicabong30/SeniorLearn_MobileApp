import { createServer } from 'node:http';
import express from 'express';
import { expect, it } from 'vitest';
import { isAllowedCorsOrigin, isSameOrigin, seniorLearnCors } from './cors.js';

async function withServer(run: (baseUrl: string) => Promise<void>) {
  const app = express();
  app.use(seniorLearnCors);
  app.get('/api-docs', (_request, response) => response.status(200).send('Swagger UI'));
  app.get('/health', (_request, response) => response.status(200).json({ status: 'ok' }));
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected a TCP server address');
  try { await run(`http://127.0.0.1:${address.port}`); } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
}

it('accepts configured Expo Web and same-origin Swagger origins', async () => {
  const previous = process.env.CLIENT_ORIGIN;
  process.env.CLIENT_ORIGIN = 'https://expo.example.test:8081,https://192.168.1.25:8081';
  try {
    expect(isAllowedCorsOrigin('https://expo.example.test:8081', 'localhost:4000')).toBe(true);
    expect(isAllowedCorsOrigin('https://192.168.1.25:8081', 'localhost:4000')).toBe(true);
    expect(isSameOrigin('https://localhost:4000', 'localhost:4000', 'https')).toBe(true);
    expect(isAllowedCorsOrigin('https://localhost:4000', 'localhost:4000')).toBe(true);
  } finally { process.env.CLIENT_ORIGIN = previous; }
});

it('rejects an untrusted origin with a CORS-specific 403 response', async () => {
  await withServer(async baseUrl => {
    const response = await fetch(`${baseUrl}/health`, { headers: { Origin: 'https://evil.example' } });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Origin is not allowed by CORS', code: 'CORS_ORIGIN_DENIED' });
  });
});

it('answers trusted OPTIONS preflight and permits a Swagger request', async () => {
  await withServer(async baseUrl => {
    const preflight = await fetch(`${baseUrl}/api/auth/login`, { method: 'OPTIONS', headers: { Origin: 'http://localhost:8081', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,authorization' } });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('http://localhost:8081');
    const swagger = await fetch(`${baseUrl}/api-docs`, { headers: { Origin: baseUrl } });
    expect(swagger.status).toBe(200);
    expect(swagger.headers.get('access-control-allow-origin')).toBe(baseUrl);
  });
});
