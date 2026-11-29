import { NextFunction, Request, Response } from 'express';

const LOCAL_DEVELOPMENT_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const ALLOWED_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'];
const ALLOWED_HEADERS = ['Content-Type', 'Authorization'];

function configuredOrigins(): Set<string> {
  return new Set((process.env.CLIENT_ORIGIN || '').split(',').map(value => value.trim()).filter(Boolean));
}

function isLocalDevelopmentOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && LOCAL_DEVELOPMENT_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

/** A Swagger page served by this API is always allowed to call this API. */
export function isSameOrigin(origin: string, requestHost: string | undefined, protocol: string): boolean {
  if (!requestHost) return false;
  try {
    const url = new URL(origin);
    return url.protocol === `${protocol}:` && url.host.toLowerCase() === requestHost.toLowerCase();
  } catch {
    return false;
  }
}

export function isAllowedCorsOrigin(origin: string, requestHost?: string, protocol = 'https'): boolean {
  return configuredOrigins().has(origin)
    || isSameOrigin(origin, requestHost, protocol)
    || (process.env.NODE_ENV !== 'production' && isLocalDevelopmentOrigin(origin));
}

function appendVary(response: Response, value: string) {
  const current = response.getHeader('Vary');
  const values = new Set(String(current || '').split(',').map(item => item.trim()).filter(Boolean));
  values.add(value);
  response.setHeader('Vary', [...values].join(', '));
}

/**
 * Exact-origin CORS policy for browser clients. Native Expo clients do not send
 * Origin and are unaffected. No wildcard is used because API bearer tokens are
 * carried in the Authorization header.
 */
export function seniorLearnCors(request: Request, response: Response, next: NextFunction) {
  const origin = request.get('Origin');
  if (!origin) return next();

  const protocol = request.protocol || (request.secure ? 'https' : 'http');
  if (!isAllowedCorsOrigin(origin, request.get('host'), protocol)) {
    return response.status(403).json({ error: 'Origin is not allowed by CORS', code: 'CORS_ORIGIN_DENIED' });
  }

  appendVary(response, 'Origin');
  response.setHeader('Access-Control-Allow-Origin', origin);
  response.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS.join(', '));
  response.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS.join(', '));
  response.setHeader('Access-Control-Max-Age', '600');

  if (request.method === 'OPTIONS') return response.sendStatus(204);
  return next();
}
