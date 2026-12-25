import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import type { Request, RequestHandler } from 'express';
import { config } from './config.js';
import type { Db } from './db.js';

const scryptAsync = promisify(scrypt) as (p: string, s: string, n: number) => Promise<Buffer>;

export interface User { id: number; email: string; name: string; role: 'fan' | 'admin' }
export type AuthedRequest = Request & { user: User };

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await scryptAsync(password, salt, 64)).toString('hex')}`;
}
export async function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await scryptAsync(password, salt, 64), Buffer.from(hash, 'hex'));
}
export const issueToken = (u: User) => jwt.sign({ sub: String(u.id) }, config.jwtSecret, { expiresIn: '7d', algorithm: 'HS256' });

/** Verifies the bearer token and reloads the user, so the role always comes from the server. */
export function requireAuth(db: Db, role?: 'admin'): RequestHandler {
  return async (req, res, next) => {
    try {
      const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
      if (!token) return void res.status(401).json({ error: 'Log in to continue.' });
      let id: number;
      try {
        id = Number((jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as { sub: string }).sub);
      } catch {
        return void res.status(401).json({ error: 'Your session expired. Log in again.' });
      }
      const [user] = await db.query<User>(`SELECT id, email, name, role FROM users WHERE id = $1`, [id]);
      if (!user) return void res.status(401).json({ error: 'Account not found. Log in again.' });
      if (role && user.role !== role) return void res.status(403).json({ error: 'Admins only.' });
      (req as AuthedRequest).user = user;
      next();
    } catch (e) { next(e); }
  };
}

export async function seedAdmin(db: Db) {
  if (!config.adminEmail || !config.adminPassword) return;
  await db.query(
    `INSERT INTO users (email, name, password_hash, role) VALUES ($1, 'Match Admin', $2, 'admin')
     ON CONFLICT (email) DO UPDATE SET role = 'admin', password_hash = EXCLUDED.password_hash`,
    [config.adminEmail, await hashPassword(config.adminPassword)]);
}
