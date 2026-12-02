/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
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
import { useCallback, useEffect, useRef, useState } from 'react';
import { AiSettingsView } from './components/AiSettingsView';
import { CommunityView } from './components/CommunityView';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GamesHub } from './components/games/GamesHub';
import { MockExamsView } from './components/MockExamsView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PdfAndScraperView } from './components/PdfAndScraperView';
import { ProfileView } from './components/ProfileView';
import { QuestionBankView } from './components/QuestionBankView';
import { SignInScreen } from './components/SignInScreen';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { getPendingAttempts, loadOfflineQuestions, removePendingAttempt } from './lib/offlineDb';
import { type AuthSessionUser, getAuthProvider, getRepositories } from './repositories';
import type {
  AchievementBadge,
  QuestionItem,
  StudyGoalProfile,
  UserProfile,
  UserRole,
} from './types';

type ActiveSection =
  | 'questions'
  | 'pdfs'
  | 'settings'
  | 'dashboard'
  | 'exams'
  | 'games'
  | 'community'
  | 'profile';

function AppShell() {
  const authProvider = getAuthProvider();
  const repos = getRepositories();
  const isOnline = useOnlineStatus();
  const [authChecked, setAuthChecked] = useState(false);
  const [sessionUser, setSessionUser] = useState<AuthSessionUser | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  const [section, setSection] = useState<ActiveSection>('questions');
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profiles, setProfiles] = useState<StudyGoalProfile[]>([]);
  const [achievements, setAchievements] = useState<AchievementBadge[]>([]);
  const [summary, setSummary] = useState({
    totalAttempts: 0,
    correctAttempts: 0,
    totalBankQuestions: 0,
  });

  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const [profileFocus, setProfileFocus] = useState<'subscription' | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [linkedForumQuestion, setLinkedForumQuestion] = useState<QuestionItem | null>(null);
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const [isSyncingOffline, setIsSyncingOffline] = useState(false);
  const [rankingRefreshSignal, setRankingRefreshSignal] = useState(0);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.style.colorScheme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#0B1120' : '#2563EB');
  }, [theme]);

  useEffect(() => {
    const unsub = authProvider.initAuthListener(
      (user) => {
        setSessionUser(user);
        setAuthChecked(true);
      },
      () => {
        setSessionUser(null);
        setUserProfile(null);
        setAuthChecked(true);
      },
    );
    return () => unsub();
  }, [authProvider]);

  const loadAccountState = useCallback(async () => {
    if (!sessionUser) return;
    try {
      const data = await repos.users.syncWorkspace(sessionUser);
      setAccountError(null);
      setUserProfile(data.user);
      setProfiles(data.profiles);
      // O álbum completo vem sob demanda; o sync legado é fallback offline.
      const medalhas = await repos.gamification
        .listAchievements(sessionUser.uid)
        .catch(() => data.achievements);
      setAchievements(medalhas);
      setSummary(data.summary);
      if (data.user.preferredTheme === 'dark' || data.user.preferredTheme === 'light') {
        setTheme(data.user.preferredTheme);
      }
    } catch (err) {
      console.error('Failed to sync workspace:', err);
      setAccountError(err instanceof Error ? err.message : 'Não foi possível carregar sua conta.');
    }
  }, [sessionUser, repos]);

  useEffect(() => {
    loadAccountState();
  }, [loadAccountState]);

  const refreshPendingOfflineCount = useCallback(async () => {
    const pending = await getPendingAttempts().catch(() => []);
    setPendingOfflineCount(pending.length);
  }, []);

  useEffect(() => {
    refreshPendingOfflineCount();
  }, [refreshPendingOfflineCount]);

  const syncOfflineAttemptsNow = useCallback(async () => {
    if (!isOnline || !sessionUser) return;
    const pending = await getPendingAttempts().catch(() => []);
    if (pending.length === 0) return;

    setIsSyncingOffline(true);
    try {
      const cached = await loadOfflineQuestions().catch(() => []);
      const cloudPack = await repos.questions.fetchOfflinePack().catch(() => []);
      // A versão da nuvem prevalece sobre o cache antigo (rótulos atualizados).
      const qMap = new Map([...cached, ...cloudPack].map((q) => [q.id, q]));

      for (const att of pending) {
        const question = qMap.get(att.questionId);
        if (!question) continue;
        try {
          await repos.questions.submitAttempt(sessionUser.uid, {
            question,
            selectedOption: att.selectedOption,
            timeSpentSec: att.timeSpentSec,
            profileId: att.profileId ?? null,
            // Fila legada pode não ter o campo: omitir preserva o estado do servidor.
            ...(typeof att.isBookmarked === 'boolean' ? { isBookmarked: att.isBookmarked } : {}),
          });
        } catch {
          // Falha isolada não descarta a tentativa nem bloqueia as próximas.
          continue;
        }
        if (att.id !== undefined) await removePendingAttempt(att.id);
      }
    } finally {
      const remaining = await getPendingAttempts().catch(() => []);
      setPendingOfflineCount(remaining.length);
      await loadAccountState().catch(() => {});
      setIsSyncingOffline(false);
    }
  }, [isOnline, sessionUser, repos, loadAccountState]);

  useEffect(() => {
    if (isOnline && sessionUser && pendingOfflineCount > 0) {
      syncOfflineAttemptsNow();
    }
  }, [isOnline, sessionUser, pendingOfflineCount, syncOfflineAttemptsNow]);

  const handleToggleTheme = async () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
    if (sessionUser) {
      repos.users.updatePreferences(sessionUser.uid, { preferredTheme: nextTheme }).catch(() => {});
    }
  };

  const goToSection = (next: ActiveSection) => setSection(next);

  const openProfile = (focus: 'subscription' | null = null) => {
    setProfileFocus(focus);
    setSection('profile');
    setUserMenuOpen(false);
  };

  const handleSignOut = async () => {
    setUserMenuOpen(false);
    await authProvider.signOut();
  };

  useEffect(() => {
    if (!userMenuOpen) return;
    document.querySelector<HTMLElement>('[data-account-menu] [data-account-menuitem]')?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setUserMenuOpen(false);
        accountTriggerRef.current?.focus();
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      if (!(event.target as HTMLElement).closest('[data-account-menu]')) setUserMenuOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [userMenuOpen]);

  const userRole: UserRole = userProfile?.role || 'user';
  const isAdmin = userRole === 'admin';
  const canAccessEditorial = isAdmin || userRole === 'editor';

  useEffect(() => {
    if (section === 'pdfs' && !canAccessEditorial) {
      setSection('questions');
    }
    if (section === 'settings' && !isAdmin) {
      setSection('questions');
    }
  }, [section, canAccessEditorial, isAdmin]);

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300 text-sm">
        Carregando plataforma...
      </div>
    );
  }

  if (!sessionUser) {
    return (
      <SignInScreen theme={theme} onToggleTheme={handleToggleTheme} onSuccess={loadAccountState} />
    );
  }

  if (!userProfile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B1120] px-4">
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center space-y-3">
          <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            {accountError ? 'Não foi possível carregar sua conta' : 'Sincronizando perfil...'}
          </h1>
          {accountError ? (
            <>
              <p role="alert" className="text-sm text-slate-600 dark:text-slate-400">
                {accountError}
              </p>
              <button
                type="button"
                onClick={() => void loadAccountState()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
              >
                Tentar novamente
              </button>
            </>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Aguarde enquanto buscamos seus dados e o banco de questões.
            </p>
          )}
        </div>
      </div>
    );
  }

  const activeProfile = profiles.find((p) => p.isActive) || profiles[0] || null;
  const userInitials = (userProfile.displayName || userProfile.email || 'AF')
    .split(/[\s@]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  const navItems: {
    id: ActiveSection;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'questions', label: 'Questões', shortLabel: 'Questões', icon: BookOpen },
    ...(canAccessEditorial
      ? [
          {
            id: 'pdfs' as ActiveSection,
            label: isAdmin ? 'Admin & Coletas' : 'Editorial PDFs',
            shortLabel: 'Admin',
            icon: FileText,
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            id: 'settings' as ActiveSection,
            label: 'Configurações',
            shortLabel: 'IA',
            icon: Settings,
          },
        ]
      : []),
    { id: 'dashboard', label: 'Painel IA', shortLabel: 'Painel', icon: LayoutDashboard },
    { id: 'exams', label: 'Simulados', shortLabel: 'Simulados', icon: Timer },
    { id: 'games', label: 'Jogos', shortLabel: 'Jogos', icon: Crown },
    { id: 'community', label: 'Comunidade', shortLabel: 'Fórum', icon: MessageSquare },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 pb-20 lg:pb-10">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => goToSection('questions')}
            className="text-lg font-bold tracking-tight font-display text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            AprovaFoco
          </button>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => goToSection(item.id)}
                aria-current={section === item.id ? 'page' : undefined}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  section === item.id
                    ? 'border-blue-600 text-slate-900 dark:text-white font-semibold'
                    : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="relative shrink-0" data-account-menu>
            <button
              ref={accountTriggerRef}
              type="button"
              onClick={() => setUserMenuOpen((open) => !open)}
              aria-expanded={userMenuOpen}
              aria-controls="account-menu"
              aria-label="Abrir menu da conta"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">
                {userInitials || 'AF'}
              </span>
              <span className="hidden text-xs font-semibold text-slate-700 dark:text-slate-200 sm:block">
                {userProfile.displayName || 'Minha conta'}
              </span>
            </button>

            {userMenuOpen && (
              <div
                id="account-menu"
                className="absolute right-0 top-full z-40 mt-2 w-60 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl shadow-slate-900/5"
              >
                <div className="border-b border-slate-100 dark:border-slate-800 px-4 py-3">
                  <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {userProfile.displayName || 'Estudante'}
                  </p>
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {userProfile.email} · Nível {userProfile.level} · {userProfile.xp} XP
                  </p>
                </div>
                <div className="p-1.5">
                  <button
                    type="button"
                    data-account-menuitem
                    onClick={() => openProfile('subscription')}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Crown className="w-4 h-4 text-amber-500" /> Assinatura
                  </button>
                  <button
                    type="button"
                    data-account-menuitem
                    onClick={() => openProfile()}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <UserCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400" /> Perfil
                  </button>
                  <button
                    type="button"
                    data-account-menuitem
                    onClick={() => {
                      goToSection('dashboard');
                      setUserMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <LayoutDashboard className="w-4 h-4 text-slate-500 dark:text-slate-400" />{' '}
                    Painel
                  </button>
                </div>
                <div className="border-t border-slate-100 dark:border-slate-800 p-1.5">
                  <button
                    type="button"
                    data-account-menuitem
                    onClick={() => void handleSignOut()}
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

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {section === 'questions' && (
          <QuestionBankView
            currentUser={userProfile}
            activeProfileId={activeProfile?.id || null}
            onUserUpdated={(u) => {
              setUserProfile(u);
              loadAccountState();
            }}
            onPendingOfflineChange={refreshPendingOfflineCount}
            onOpenForumForQuestion={(q) => {
              setLinkedForumQuestion(q);
              setSection('community');
            }}
            onQuestionsMutated={loadAccountState}
          />
        )}

        {section === 'pdfs' && canAccessEditorial && (
          <PdfAndScraperView
            user={userProfile}
            onUserUpdated={(u) => {
              setUserProfile(u);
              loadAccountState();
            }}
            onQuestionsAdded={loadAccountState}
            onOpenAiSettings={() => goToSection('settings')}
          />
        )}

        {section === 'settings' && isAdmin && <AiSettingsView user={userProfile} />}

        {section === 'dashboard' && (
          <DashboardView
            user={userProfile}
            activeProfile={activeProfile}
            achievements={achievements}
            summary={summary}
            onUserUpdated={setUserProfile}
            onNavigateQuestions={() => setSection('questions')}
          />
        )}

        {section === 'exams' && (
          <MockExamsView
            user={userProfile}
            onUserUpdated={(u) => {
              setUserProfile(u);
              setRankingRefreshSignal((s) => s + 1);
              loadAccountState();
            }}
            rankingRefreshSignal={rankingRefreshSignal}
          />
        )}

        {section === 'games' && <GamesHub uid={sessionUser.uid} />}

        {section === 'community' && (
          <CommunityView
            user={userProfile}
            linkedQuestion={linkedForumQuestion}
            onClearLinkedQuestion={() => setLinkedForumQuestion(null)}
          />
        )}

        {section === 'profile' && (
          <ProfileView
            user={userProfile}
            profiles={profiles}
            theme={theme}
            achievements={achievements}
            focus={profileFocus}
            onToggleTheme={handleToggleTheme}
            onUserUpdated={setUserProfile}
            onProfilesChanged={loadAccountState}
            onAchievementsChanged={setAchievements}
          />
        )}
      </main>

      {/* Tablet & Mobile Bottom Thumb Navigation (<= 15% height) */}
      <nav
        aria-label="Navegação principal móvel"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-2 py-1.5 grid gap-1"
        style={{ gridTemplateColumns: `repeat(${Math.max(navItems.length, 1)}, minmax(0, 1fr))` }}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => goToSection(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'text-blue-600 dark:text-blue-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-full">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      <OfflineIndicator
        pendingCount={pendingOfflineCount}
        onSyncNow={syncOfflineAttemptsNow}
        isSyncing={isSyncingOffline}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
