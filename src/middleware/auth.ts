import type { IncomingHttpHeaders } from 'node:http';
import { eq } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { toHeaders } from '../server/auth/headers.ts';
import { auth } from '../server/auth/index.ts';
import { getPgDb } from '../server/db/client.ts';
import { usersTable } from '../server/db/schema.ts';
import type { UserRole } from '../types.ts';

export interface AuthPrincipal {
  uid: string;
  email?: string | undefined;
  name?: string | undefined;
  role?: UserRole | undefined;
  level?: number | undefined;
}

export interface AuthRequest extends Request {
  user?: AuthPrincipal;
  /** Preenchido pelo rate limiter para não repetir a consulta da sessão. */
  sessionResolved?: boolean;
}

/**
 * Fonte única de verdade da identidade: sessão do Better Auth + papel no Postgres.
 * Usada tanto nas rotas HTTP quanto no upgrade do WebSocket.
 */
export async function resolveSessionPrincipal(
  headers: IncomingHttpHeaders,
): Promise<AuthPrincipal | null> {
  const session = await auth.api.getSession({ headers: toHeaders(headers) });
  if (!session?.user?.id) return null;

  const db = getPgDb();
  const [userRow] = await db
    .select({
      id: usersTable.id,
      email: usersTable.email,
      displayName: usersTable.displayName,
      role: usersTable.role,
      level: usersTable.level,
    })
    .from(usersTable)
    .where(eq(usersTable.id, session.user.id))
    .limit(1);

  if (!userRow) return null;

  return {
    uid: userRow.id,
    email: userRow.email,
    name: userRow.displayName || undefined,
    role: (userRow.role as UserRole) || 'user',
    level: userRow.level,
  };
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  if (req.sessionResolved) {
    if (!req.user) return res.status(401).json({ error: 'Sessão inválida ou ausente.' });
    return next();
  }
  try {
    const principal = await resolveSessionPrincipal(req.headers);
    req.sessionResolved = true;
    if (!principal) {
      return res.status(401).json({ error: 'Sessão inválida ou ausente.' });
    }
    req.user = principal;
    return next();
  } catch (err) {
    console.error('Auth lookup failed:', err);
    return res.status(500).json({ error: 'Erro ao validar sessão.' });
  }
};

export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Autenticação necessária.' });
    }
    const role = req.user.role || 'user';
    if (!allowedRoles.includes(role)) {
      return res.status(403).json({ error: 'Permissão insuficiente para esta operação.' });
    }
    return next();
  };
};
