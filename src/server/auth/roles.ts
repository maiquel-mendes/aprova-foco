import type { UserRole } from '../../types.ts';

export interface BootstrapRoleInput {
  email: string;
  bootstrapEmail?: string | null;
}

/**
 * Papel aplicado no cadastro quando um e-mail de bootstrap é configurado.
 * A eleição atômica do primeiro usuário é feita em `auth/index.ts`, via claim
 * único no banco — um `count(*)` antes do insert teria race entre cadastros.
 */
export function chooseInitialRole({ email, bootstrapEmail }: BootstrapRoleInput): UserRole {
  const normalizedEmail = email.trim().toLowerCase();
  const configuredBootstrap = (bootstrapEmail || '').trim().toLowerCase();

  return configuredBootstrap && normalizedEmail === configuredBootstrap ? 'admin' : 'user';
}
