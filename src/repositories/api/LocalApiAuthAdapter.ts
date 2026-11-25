import type { AuthSessionUser, IAuthProvider } from '../contracts';

function getApiBaseUrl(): string {
  const base = (import.meta.env.VITE_API_BASE_URL || '').trim();
  return base.endsWith('/') ? base.slice(0, -1) : base;
}

export class LocalApiAuthAdapter implements IAuthProvider {
  readonly mode = 'local' as const;

  // Kept strictly in JS memory (never localStorage/sessionStorage)
  private memoryToken: string | null = null;
  private currentUser: AuthSessionUser | null = null;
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

  initAuthListener(
    onAuthenticated: (user: AuthSessionUser) => void,
    onUnauthenticated: () => void,
  ): () => void {
    const entry = { onAuthenticated, onUnauthenticated };
    this.listeners.add(entry);
    if (this.currentUser) {
      onAuthenticated(this.currentUser);
    } else {
      onUnauthenticated();
    }
    return () => {
      this.listeners.delete(entry);
    };
  }

  async signInWithPassword(email: string, password: string): Promise<AuthSessionUser> {
    const res = await fetch(`${getApiBaseUrl()}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'Credenciais inválidas.');
    }
    this.memoryToken = String(data.token || '');
    this.currentUser = data.user as AuthSessionUser;
    this.notify();
    return this.currentUser;
  }

  async registerWithPassword(
    email: string,
    password: string,
    displayName: string,
  ): Promise<AuthSessionUser> {
    const res = await fetch(`${getApiBaseUrl()}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, displayName }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'Não foi possível criar a conta.');
    }
    this.memoryToken = String(data.token || '');
    this.currentUser = data.user as AuthSessionUser;
    this.notify();
    return this.currentUser;
  }

  async getAccessToken(): Promise<string | null> {
    return this.memoryToken;
  }

  async signOut(): Promise<void> {
    this.memoryToken = null;
    this.currentUser = null;
    this.notify();
  }
}
