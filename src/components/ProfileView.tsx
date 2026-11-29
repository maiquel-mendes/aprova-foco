import { Check, Crown, Moon, Plus, Sun, UserCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  type AchievementFilterState,
  DEFAULT_ACHIEVEMENT_FILTERS,
} from '../lib/achievement-filters';
import { getRepositories } from '../repositories';
import {
  ACHIEVEMENT_CATEGORIES,
  ACHIEVEMENT_RARITIES,
  CATEGORY_LABELS,
  RARITY_LABELS,
} from '../shared/gamification/catalog';
import type { AchievementBadge, StudyGoalProfile, UserProfile } from '../types';
import { MedalGrid } from './MedalGrid';
import { PWAInstallButton } from './PWAInstallButton';

interface ProfileViewProps {
  user: UserProfile;
  profiles: StudyGoalProfile[];
  theme: 'light' | 'dark';
  achievements?: AchievementBadge[];
  focus?: 'subscription' | null;
  onToggleTheme: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onProfilesChanged: () => void;
  onAchievementsChanged?: (achievements: AchievementBadge[]) => void;
}

const CARD =
  'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6';
const LABEL = 'block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5';
const INPUT =
  'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100';

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  profiles,
  theme,
  achievements = [],
  focus,
  onToggleTheme,
  onUserUpdated,
  onProfilesChanged,
  onAchievementsChanged,
}) => {
  const repos = getRepositories();
  const subscriptionRef = useRef<HTMLElement>(null);
  const [newProfileName, setNewProfileName] = useState('');
  const [newCareer, setNewCareer] = useState('Policial');
  const [newBoard, setNewBoard] = useState('Cebraspe');
  const [displayName, setDisplayName] = useState(user.displayName || '');
  const [dailyGoal, setDailyGoal] = useState(user.dailyGoal);
  const [busy, setBusy] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [album, setAlbum] = useState(achievements);
  const [albumFilters, setAlbumFilters] = useState<AchievementFilterState>(
    DEFAULT_ACHIEVEMENT_FILTERS,
  );
  const [albumFeedback, setAlbumFeedback] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(user.displayName || '');
    setDailyGoal(user.dailyGoal);
  }, [user.displayName, user.dailyGoal]);

  useEffect(() => {
    setAlbum(achievements);
  }, [achievements]);

  useEffect(() => {
    if (focus === 'subscription') subscriptionRef.current?.scrollIntoView({ block: 'start' });
  }, [focus]);

  const roleLabel =
    user.role === 'admin' ? 'Administrador' : user.role === 'editor' ? 'Editor' : 'Estudante';
  const initials = (user.displayName || user.email || 'AF')
    .split(/[\s@]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  const handleTogglePin = async (badgeKey: string) => {
    const badge = album.find((entry) => entry.badgeKey === badgeKey);
    if (!badge || badge.unlocked === false) return;

    const pinnedKeys = album
      .filter((entry) => entry.pinned === true)
      .map((entry) => entry.badgeKey);
    const nextKeys = badge.pinned
      ? pinnedKeys.filter((key) => key !== badgeKey)
      : [...pinnedKeys, badgeKey];
    if (nextKeys.length > 3) {
      setAlbumFeedback('Você pode fixar no máximo 3 medalhas.');
      return;
    }

    setBusy(true);
    setAlbumFeedback(null);
    try {
      const updated = await repos.gamification.setPinnedAchievements(user.id, {
        badgeKeys: nextKeys,
      });
      setAlbum(updated);
      onAchievementsChanged?.(updated);
      setAlbumFeedback('Medalhas fixadas atualizadas.');
    } catch (error) {
      setAlbumFeedback(
        error instanceof Error ? error.message : 'Não foi possível atualizar as medalhas fixadas.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleActivateProfile = async (id: string) => {
    setBusy(true);
    try {
      await repos.users.activateStudyProfile(user.uid, id);
      onProfilesChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;
    setBusy(true);
    try {
      await repos.users.createStudyProfile(user.uid, {
        name: newProfileName,
        career: newCareer,
        targetBoard: newBoard,
      });
      setNewProfileName('');
      onProfilesChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfileSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProfileFeedback(null);
    setProfileError(null);
    try {
      const updated = await repos.users.updatePreferences(user.uid, {
        displayName: displayName.trim(),
        dailyGoal,
      });
      onUserUpdated(updated);
      setProfileFeedback('Informações do seu perfil atualizadas.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Erro ao atualizar perfil.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Minha conta
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Seus dados, preferências, editais e plano em um só lugar.
          </p>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white">
            {initials || 'AF'}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {user.displayName || 'Estudante'}
            </p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {user.email} · {roleLabel} · Nível {user.level}
            </p>
          </div>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={`${CARD} space-y-4`} aria-labelledby="profile-data-title">
          <div>
            <h2
              id="profile-data-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Dados pessoais
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Como seu nome aparece no ranking e no fórum.
            </p>
          </div>

          <div aria-live="polite" className="space-y-2">
            {profileFeedback && (
              <p
                role="status"
                className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200"
              >
                {profileFeedback}
              </p>
            )}
            {profileError && (
              <p
                role="alert"
                className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300"
              >
                {profileError}
              </p>
            )}
          </div>

          <form onSubmit={handleSaveProfileSettings} className="space-y-4">
            <div>
              <label htmlFor="profile-display-name" className={LABEL}>
                Nome de exibição
              </label>
              <input
                id="profile-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                minLength={2}
                maxLength={60}
                required
                placeholder="Seu nome no ranking e fórum"
                className={INPUT}
              />
            </div>
            <div>
              <label htmlFor="profile-daily-goal" className={LABEL}>
                Meta diária de questões
              </label>
              <input
                id="profile-daily-goal"
                type="number"
                min={5}
                max={200}
                value={dailyGoal}
                onChange={(e) => setDailyGoal(Number(e.target.value))}
                className={`${INPUT} w-32 font-mono-num`}
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Salvando...' : 'Salvar alterações'}
            </button>
          </form>
        </section>

        <section className={`${CARD} space-y-4`} aria-labelledby="profile-preferences-title">
          <div>
            <h2
              id="profile-preferences-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Preferências
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Aparência e acesso offline ao seu material.
            </p>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-3">
            <div>
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">Aparência</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {theme === 'dark' ? 'Modo escuro ativo' : 'Modo claro ativo'}
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-4 h-4 text-amber-400" /> Modo claro
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-blue-600" /> Modo escuro
                </>
              )}
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-3">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">App offline</p>
            <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
              Instale para estudar sem internet e sincronizar depois.
            </p>
            <PWAInstallButton />
          </div>
        </section>

        <section
          className={`${CARD} space-y-4 lg:col-span-2`}
          aria-labelledby="profile-study-profiles-title"
        >
          <div>
            <h2
              id="profile-study-profiles-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Perfis de estudo
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Alterne entre editais sem perder seu progresso.
            </p>
          </div>

          {profiles.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-3 py-4 text-sm text-slate-500 dark:text-slate-400">
              Nenhum perfil de edital cadastrado. Cadastre o primeiro abaixo.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {profiles.map((profile) => (
                <button
                  key={profile.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={profile.isActive}
                  onClick={() => void handleActivateProfile(profile.id)}
                  className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                    profile.isActive
                      ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {profile.name}
                    </span>
                    <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                      {profile.career} · Banca {profile.targetBoard}
                    </span>
                  </span>
                  {profile.isActive && (
                    <UserCheck className="ml-2 w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" />
                  )}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={handleCreateProfile}
            className="grid gap-2 sm:grid-cols-[1fr_9rem_9rem_auto]"
          >
            <div>
              <label htmlFor="profile-new-name" className="sr-only">
                Nome do novo edital
              </label>
              <input
                id="profile-new-name"
                type="text"
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder="Novo edital (ex.: Polícia Federal — Agente)"
                className={INPUT}
              />
            </div>
            <div>
              <label htmlFor="profile-new-career" className="sr-only">
                Área do novo edital
              </label>
              <select
                id="profile-new-career"
                value={newCareer}
                onChange={(e) => setNewCareer(e.target.value)}
                className={INPUT}
              >
                <option value="Tribunais">Tribunais</option>
                <option value="Fiscal">Fiscal</option>
                <option value="Administrativo">Administrativo</option>
                <option value="Policial">Policial</option>
                <option value="Bancos">Bancos</option>
                <option value="TI">TI</option>
              </select>
            </div>
            <div>
              <label htmlFor="profile-new-board" className="sr-only">
                Banca do novo edital
              </label>
              <select
                id="profile-new-board"
                value={newBoard}
                onChange={(e) => setNewBoard(e.target.value)}
                className={INPUT}
              >
                <option value="Cebraspe">Cebraspe</option>
                <option value="FGV">FGV</option>
                <option value="FCC">FCC</option>
                <option value="Vunesp">Vunesp</option>
                <option value="Cesgranrio">Cesgranrio</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={busy || !newProfileName.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Adicionar
            </button>
          </form>
        </section>

        <section
          className={`${CARD} space-y-4 lg:col-span-2`}
          aria-labelledby="profile-medals-title"
        >
          <div>
            <h2
              id="profile-medals-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Álbum de medalhas
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Fixe até 3 medalhas para exibir na comunidade.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className={LABEL}>
              Categoria
              <select
                aria-label="Filtrar medalhas por categoria"
                className={INPUT}
                value={albumFilters.category}
                onChange={(event) =>
                  setAlbumFilters((current) => ({
                    ...current,
                    category: event.target.value as AchievementFilterState['category'],
                  }))
                }
              >
                <option value="all">Todas</option>
                {ACHIEVEMENT_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {CATEGORY_LABELS[category]}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              Raridade
              <select
                aria-label="Filtrar medalhas por raridade"
                className={INPUT}
                value={albumFilters.rarity}
                onChange={(event) =>
                  setAlbumFilters((current) => ({
                    ...current,
                    rarity: event.target.value as AchievementFilterState['rarity'],
                  }))
                }
              >
                <option value="all">Todas</option>
                {ACHIEVEMENT_RARITIES.map((rarity) => (
                  <option key={rarity} value={rarity}>
                    {RARITY_LABELS[rarity]}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              Estado
              <select
                aria-label="Filtrar medalhas por estado"
                className={INPUT}
                value={albumFilters.status}
                onChange={(event) =>
                  setAlbumFilters((current) => ({
                    ...current,
                    status: event.target.value as AchievementFilterState['status'],
                  }))
                }
              >
                <option value="all">Todas</option>
                <option value="unlocked">Desbloqueadas</option>
                <option value="locked">Bloqueadas</option>
              </select>
            </label>
          </div>

          <div aria-live="polite" className="min-h-4 text-xs">
            {albumFeedback ? (
              <p
                role={albumFeedback.includes('máximo') ? 'alert' : 'status'}
                className={
                  albumFeedback.includes('máximo')
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }
              >
                {albumFeedback}
              </p>
            ) : null}
          </div>

          <MedalGrid
            badges={album}
            variant="album"
            filters={albumFilters}
            onTogglePin={(badgeKey) => void handleTogglePin(badgeKey)}
            busy={busy}
          />
        </section>

        <section
          ref={subscriptionRef}
          className={`${CARD} space-y-4 lg:col-span-2`}
          aria-labelledby="profile-subscription-title"
        >
          <div className="flex items-center gap-2">
            <Crown className="w-4 h-4 text-amber-500" />
            <h2
              id="profile-subscription-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Assinatura
            </h2>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Todos os recursos avançados estão liberados nesta versão. A estrutura de assinatura
            mensal já está preparada.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Área gratuita
              </p>
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Até 20 questões por dia, 1 perfil de edital e fórum comunitário.
              </p>
            </div>
            <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/30 p-4 space-y-1.5">
              <p className="flex items-center gap-1 text-sm font-semibold text-blue-700 dark:text-blue-300">
                <Check className="w-3.5 h-3.5" /> Assinatura mensal
              </p>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                PDFs ilimitados, IA adaptativa, simulados, offline e backup JSON.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
