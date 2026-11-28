import type { AuthProviders, AuthSessionUser, IAuthProvider } from '../contracts';

interface BetterAuthUser {
  id: string;
  email: string;
  name?: string | null;
  image?: string | null;
}

interface AuthResponse {
  token?: string;
  user?: BetterAuthUser;
  url?: string;
}

function getApiBaseUrl(): string {
  const base = (import.meta.env['VITE_API_BASE_URL'] || '').trim();
  return base.endsWith('/') ? base.slice(0, -1) : base;
}

async function readAuthResponse(res: Response): Promise<AuthResponse> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || data?.message || 'Não foi possível autenticar.');
  }
  return data as AuthResponse;
}

function toSessionUser(user: BetterAuthUser): AuthSessionUser {
  return {
    uid: user.id,
    email: user.email,
    displayName: user.name ?? null,
    photoURL: user.image ?? null,
  };
}

/**
 * Adaptador do Better Auth. A sessão vive em cookie HttpOnly; nenhum token fica
 * em memória, localStorage ou query string.
 */
export class BetterAuthApiAdapter implements IAuthProvider {
  readonly mode = 'better-auth' as const;

  private currentUser: AuthSessionUser | null = null;
  private restoreStarted = false;
  private listeners = new Set<{
    onAuthenticated: (user: AuthSessionUser) => void;
    onUnauthenticated: () => void;
  }>();

  private notify() {
    for (const listener of this.listeners) {
      if (this.currentUser) {
        listener.onAuthenticated(this.currentUser);
      } else {
        listener.onUnauthenticated();
      }
    }
  }

  private setUser(user: AuthSessionUser | null) {
    this.currentUser = user;
    this.notify();
  }

  private async restoreSession(): Promise<void> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/auth/get-session`, {
        credentials: 'include',
      });
      const data = await res.json().catch(() => null);
      this.setUser(res.ok && data?.user ? toSessionUser(data.user) : null);
    } catch {
      this.setUser(null);
    }
  }

  initAuthListener(
    onAuthenticated: (user: AuthSessionUser) => void,
    onUnauthenticated: () => void,
  ): () => void {
    const entry = { onAuthenticated, onUnauthenticated };
    this.listeners.add(entry);

    if (!this.restoreStarted) {
      this.restoreStarted = true;
      void this.restoreSession();
    } else if (this.currentUser) {
      onAuthenticated(this.currentUser);
    } else {
      onUnauthenticated();
    }

    return () => {
      this.listeners.delete(entry);
    };
  }

  async signInWithPassword(email: string, password: string): Promise<AuthSessionUser> {
    const res = await fetch(`${getApiBaseUrl()}/api/auth/sign-in/email`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await readAuthResponse(res);
    if (!data.user) throw new Error('A resposta de login não trouxe o usuário.');
    const user = toSessionUser(data.user);
    this.setUser(user);
    return user;
  }

  async registerWithPassword(
    email: string,
    password: string,
    displayName: string,
  ): Promise<AuthSessionUser> {
    const res = await fetch(`${getApiBaseUrl()}/api/auth/sign-up/email`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        name: displayName || email.split('@')[0],
      }),
    });
    const data = await readAuthResponse(res);
    if (!data.user) throw new Error('A resposta de cadastro não trouxe o usuário.');
    const user = toSessionUser(data.user);
    this.setUser(user);
    return user;
  }

  async signInWithGoogle(): Promise<void> {
    const res = await fetch(`${getApiBaseUrl()}/api/auth/sign-in/social`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'google', callbackURL: window.location.origin }),
    });
    const data = await readAuthResponse(res);
    if (!data.url) throw new Error('O provedor Google não retornou a URL de autorização.');
    window.location.assign(data.url);
  }

  async getAuthProviders(): Promise<AuthProviders> {
    const res = await fetch(`${getApiBaseUrl()}/api/v1/auth/providers`, {
      credentials: 'include',
    });
    if (!res.ok) return { google: false };
    const data = await res.json().catch(() => ({}));
    return { google: Boolean(data?.google) };
  }

  async signOut(): Promise<void> {
    await fetch(`${getApiBaseUrl()}/api/auth/sign-out`, {
      method: 'POST',
      credentials: 'include',
    }).catch(() => undefined);
    this.setUser(null);
  }
}
