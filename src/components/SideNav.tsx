/**
 * SideNav — barra lateral de navegação (desktop).
 *
 * Regras de exibição por papel de usuário (UserRole):
 * - user comum: Questões, Painel IA, Simulados, Jogos, Comunidade, Perfil
 * - editor:   tudo do user + Editorial PDFs
 * - admin:    tudo do editor + Configurações (IA)
 *
 * No mobile a navegação continua no bottom nav do App.tsx; este componente
 * é renderizado apenas em telas lg+.
 */

import {
  BookOpen,
  ChevronLeft,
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
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
};

const NAV_ITEMS: NavItem[] = [
  { id: 'questions', label: 'Questões', icon: BookOpen, roles: ['user', 'editor', 'admin'] },
  { id: 'pdfs', label: 'Editorial PDFs', icon: FileText, roles: ['editor', 'admin'] },
  {
    id: 'dashboard',
    label: 'Painel IA',
    icon: LayoutDashboard,
    roles: ['user', 'editor', 'admin'],
  },
  { id: 'exams', label: 'Simulados', icon: Timer, roles: ['user', 'editor', 'admin'] },
  { id: 'games', label: 'Jogos', icon: Crown, roles: ['user', 'editor', 'admin'] },
  { id: 'community', label: 'Comunidade', icon: MessageSquare, roles: ['user', 'editor', 'admin'] },
  { id: 'settings', label: 'Configurações', icon: Settings, roles: ['admin'] },
  { id: 'profile', label: 'Perfil', icon: UserCircle2, roles: ['user', 'editor', 'admin'] },
];

interface SideNavProps {
  userProfile: UserProfile | null;
  section: string;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onSelect: (id: string) => void;
}

export function SideNav({
  userProfile,
  section,
  isCollapsed,
  onToggleCollapse,
  onSelect,
}: SideNavProps) {
  const userRole: UserRole = userProfile?.role || 'user';

  const items = NAV_ITEMS.filter((item) => item.roles.includes(userRole));

  return (
    <aside
      className={`hidden lg:flex fixed inset-y-0 left-0 z-40 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-width duration-300 ${
        isCollapsed ? 'w-16' : 'w-64'
      }`}
    >
      <div className="flex h-full flex-col">
        {/* Cabeçalho da sidebar */}
        <div
          className={`flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 ${
            isCollapsed ? 'px-2' : 'px-4'
          } py-4`}
        >
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Alternar navegação lateral"
            className="ml-auto shrink-0 p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <ChevronLeft
              className={`w-5 h-5 ${isCollapsed ? 'rotate-180' : ''} text-slate-500 dark:text-slate-400`}
            />
          </button>
        </div>

        {/* Lista de navegação */}
        <nav className="flex-1 overflow-y-auto">
          <ul className="space-y-0.5">
            {items.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className={`w-5 h-5 shrink-0 ${active ? '' : 'opacity-70'}`} />
                    {!isCollapsed && <span className="truncate">{item.label}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Rodapé com perfil e sair */}
        <div
          className={`border-t border-slate-200 dark:border-slate-800 p-2 ${isCollapsed ? 'px-2' : 'px-4 py-3'}`}
        >
          <button
            type="button"
            onClick={() => onSelect('profile')}
            className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
              section === 'profile'
                ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <UserCircle2 className="w-5 h-5 shrink-0" />
            {!isCollapsed && <span className="truncate">Perfil</span>}
          </button>
          <button
            type="button"
            onClick={() => onSelect('signout')}
            className="mt-2 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-red-600 dark:text-red-400 transition-colors hover:bg-red-50 dark:hover:bg-red-950/40"
          >
            <LogOut className="w-5 h-5 shrink-0" />
            {!isCollapsed && <span className="truncate">Sair</span>}
          </button>
          {!isCollapsed && (
            <div className="mt-3 px-3">
              <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                {userProfile?.displayName || 'Estudante'}
              </p>
              <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                {userProfile?.email} · Nível {userProfile?.level}
              </p>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                {userRole}
              </span>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
