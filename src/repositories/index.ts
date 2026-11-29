import { BetterAuthApiAdapter } from './api/BetterAuthApiAdapter';
import type { IAppRepositories, IAuthProvider } from './contracts';
import { PostgresRepository, PostgresRepositoryAdapter } from './postgres/PostgresRepository';

export type { BaseRepository, RepositoryContext } from './BaseRepository';
export type {
  AuthProviders,
  AuthSessionUser,
  IAppRepositories,
  IAuthProvider,
  ICommunityRepository,
  IDashboardRepository,
  IGamificationRepository,
  IMockExamRepository,
  IPdfImportRepository,
  IQuestionRepository,
  IScraperRepository,
  IUserRepository,
  PinnedAchievementsUpdate,
} from './contracts';
export { PostgresRepository, PostgresRepositoryAdapter };

let cachedAuthProvider: IAuthProvider | null = null;
let cachedRepositories: IAppRepositories | null = null;

export function getAuthProvider(): IAuthProvider {
  if (!cachedAuthProvider) {
    cachedAuthProvider = new BetterAuthApiAdapter();
  }
  return cachedAuthProvider;
}

export function getRepositories(): IAppRepositories {
  if (!cachedRepositories) {
    cachedRepositories = new PostgresRepositoryAdapter();
  }
  return cachedRepositories;
}
