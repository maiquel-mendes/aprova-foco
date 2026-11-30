import type { AuthRequest } from '../../../middleware/auth.ts';

export interface SessionAuthor {
  uid: string;
  name: string;
  level: number;
}

/** Identidade da sessão: o corpo nunca define autor nem nível. */
export function sessionAuthor(req: AuthRequest): SessionAuthor {
  const user = req.user!;
  return {
    uid: user.uid,
    name: user.name || user.email || 'Estudante',
    level: user.level && Number.isFinite(user.level) ? user.level : 1,
  };
}
