/**
 * AppHeader — barra superior da aplicação.
 *
 * Contém: logo AprovaFoco, navegação principal por papel de usuário,
 * indicador de conexão e menu da conta (perfil, assinatura, painel, sair).
 */

import {
  BookOpen,
  Crown,
  FileText,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Settings,
  Timer,
  UserCircle2,
} from 'lucide-react';
import type React from 'react';
import type { UserProfile, UserRole } from '../types';

type NavItem = {
  id: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
};

const NAV_ITEMS: NavItem[] = [
  {
    id: 'questions',
    label: 'Questões',
    shortLabel: 'Questões',
    icon: BookOpen,
    roles: ['user', 'editor', 'admin'],
  },
  {
    id: 'pdfs',
    label: 'Editorial PDFs',
    shortLabel: 'Editorial',
    icon: FileText,
    roles: ['editor', 'admin'],
  },
  {
    id: 'dashboard',
    label: 'Painel IA',
    shortLabel: 'Painel',
    icon: LayoutDashboard,
    roles: ['user', 'editor', 'admin'],
  },
  {
    id: 'exams',
    label: 'Simulados',
    shortLabel: 'Simulados',
    icon: Timer,
    roles: ['user', 'editor', 'admin'],
  },
  {
    id: 'games',
    label: 'Jogos',
    shortLabel: 'Jogos',
    icon: Crown,
    roles: ['user', 'editor', 'admin'],
  },
  {
    id: 'community',
    label: 'Comunidade',
    shortLabel: 'Fórum',
    icon: MessageSquare,
    roles: ['user', 'editor', 'admin'],
  },
  { id: 'settings', label: 'Configurações', shortLabel: 'IA', icon: Settings, roles: ['admin'] },
];

interface AppHeaderProps {
  userProfile: UserProfile | null;
  userRole: UserRole;
  section: string;
  onSelect: (id: string) => void;
  userMenuOpen: boolean;
  onToggleUserMenu: () => void;
  onSignOut: () => void;
  /** Padding esquerdo para fazer espaço da sidebar lateral no desktop (lg:pl-16 / lg:pl-64). */
  navPaddingLeft?: string;
}

export function AppHeader({
  userProfile,
  userRole,
  section,
  onSelect,
  userMenuOpen,
  onToggleUserMenu,
  onSignOut,
  navPaddingLeft,
}: AppHeaderProps) {
  const items = NAV_ITEMS.filter((item) => item.roles.includes(userRole));

  const initials = (userProfile?.displayName || userProfile?.email || 'AF')
    .split(/[\s@]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur">
      <div
        className={`max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8 ${navPaddingLeft ?? ''}`}
      >
        <button
          type="button"
          onClick={() => onSelect('questions')}
          className="text-lg font-bold tracking-tight font-display text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          AprovaFoco
        </button>

        <nav className="hidden lg:flex items-center gap-7 text-sm font-medium">
          {items.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-blue-600 text-slate-900 dark:text-white font-semibold'
                    : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="relative shrink-0" data-account-menu>
          <button
            type="button"
            onClick={onToggleUserMenu}
            aria-expanded={userMenuOpen}
            aria-controls="account-menu"
            aria-label="Abrir menu da conta"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">
              {initials || 'AF'}
            </span>
            <span className="hidden text-xs font-semibold text-slate-700 dark:text-slate-200 sm:block">
              {userProfile?.displayName || 'Minha conta'}
            </span>
          </button>

          {userMenuOpen && (
            <div
              id="account-menu"
              className="absolute right-0 top-full z-40 mt-2 w-60 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl shadow-slate-900/5"
            >
              <div className="border-b border-slate-100 dark:border-slate-800 px-4 py-3">
                <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {userProfile?.displayName || 'Estudante'}
                </p>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {userProfile?.email} · Nível {userProfile?.level} · {userProfile?.xp} XP
                </p>
              </div>
              <div className="p-1.5">
                <button
                  type="button"
                  data-account-menuitem
                  onClick={() => {
                    onSelect('profile');
                    onToggleUserMenu();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Crown className="w-4 h-4 text-amber-500" /> Assinatura
                </button>
                <button
                  type="button"
                  data-account-menuitem
                  onClick={() => {
                    onSelect('profile');
                    onToggleUserMenu();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <UserCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400" /> Perfil
                </button>
                <button
                  type="button"
                  data-account-menuitem
                  onClick={() => {
                    onSelect('dashboard');
                    onToggleUserMenu();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <LayoutDashboard className="w-4 h-4 text-slate-500 dark:text-slate-400" /> Painel
                </button>
              </div>
              <div className="border-t border-slate-100 dark:border-slate-800 p-1.5">
                <button
                  type="button"
                  data-account-menuitem
                  onClick={() => {
                    onSignOut();
                    onToggleUserMenu();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" /> Sair
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
