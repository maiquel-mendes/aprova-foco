import {
  ArrowDown,
  ArrowUp,
  Bot,
  KeyRound,
  Loader2,
  Pencil,
  Play,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import type React from 'react';
import { credentialLabel } from '../lib/ai-provider-ordering';
import type { AiProviderItem } from '../types';
import { AiConnectionBadge } from './AiConnectionBadge';

export interface BackupEntry {
  provider: AiProviderItem;
  /** Posição na fila elegível; null quando desativado ou sem credencial. */
  position: number | null;
}

interface AiProviderListProps {
  entries: BackupEntry[];
  loading: boolean;
  error: string | null;
  busy: boolean;
  testingId: string | null;
  onRetry: () => void;
  onAdd: () => void;
  onMove: (id: string, direction: -1 | 1) => void;
  onEdit: (provider: AiProviderItem) => void;
  onMakePrincipal: (provider: AiProviderItem) => void;
  onTest: (provider: AiProviderItem) => void;
  onToggleEnabled: (provider: AiProviderItem) => void;
  onDelete: (provider: AiProviderItem) => void;
}

const BUTTON_CLASS =
  'inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer';

export const AiProviderList: React.FC<AiProviderListProps> = ({
  entries,
  loading,
  error,
  busy,
  testingId,
  onRetry,
  onAdd,
  onMove,
  onEdit,
  onMakePrincipal,
  onTest,
  onToggleEnabled,
  onDelete,
}) => {
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Modelos de backup
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Assumem na ordem exibida quando o principal falha. Só é possível reordenar provedores da
            mesma categoria: gratuitos continuam antes dos pagos.
          </p>
        </div>
        <button
          type="button"
          onClick={onAdd}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer whitespace-nowrap self-start"
        >
          <Plus className="w-3.5 h-3.5" /> Adicionar backup
        </button>
      </div>

      {loading && (
        <div className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" /> Carregando backups...
        </div>
      )}

      {!loading && error && (
        <div className="mt-4 flex flex-col gap-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-sm text-red-700 dark:text-red-300 sm:flex-row sm:items-center sm:justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={onRetry}
            className="self-start rounded-md border border-red-300 dark:border-red-800 px-3 py-1 text-xs font-semibold hover:bg-red-100 dark:hover:bg-red-900/40 cursor-pointer"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {!loading && !error && entries.length === 0 && (
        <div className="mt-5 flex flex-col items-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-4 py-10 text-center">
          <Bot className="w-6 h-6 text-slate-400" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Nenhum backup cadastrado
          </p>
          <p className="max-w-md text-xs text-slate-500 dark:text-slate-400">
            Cadastre outro provedor para que o roteador tenha uma alternativa automática.
          </p>
        </div>
      )}

      {!loading && !error && entries.length > 0 && (
        <ul className="mt-5 space-y-3">
          {entries.map((entry, index) => {
            const { provider, position } = entry;
            const previous = entries[index - 1];
            const next = entries[index + 1];
            const canMoveUp =
              position !== null && position > 1 && previous?.provider.tier === provider.tier;
            const canMoveDown = position !== null && next?.provider.tier === provider.tier;

            return (
              <li
                key={provider.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                          position !== null
                            ? 'bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {position !== null ? `${position}º backup` : 'Fora da fila'}
                      </span>
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {provider.displayName}
                      </span>
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        {provider.tier === 'free' ? 'Gratuito' : 'Pago'}
                      </span>
                      {!provider.enabled && (
                        <span className="rounded bg-amber-100 dark:bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          Desativado
                        </span>
                      )}
                    </div>
                    <p className="font-mono-num text-xs text-slate-700 dark:text-slate-200">
                      {provider.model}
                    </p>
                    <p className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <KeyRound className="w-3 h-3" /> {credentialLabel(provider)}
                    </p>
                    <AiConnectionBadge provider={provider} />
                  </div>

                  <div className="flex flex-wrap items-center gap-1 lg:justify-end">
                    <button
                      type="button"
                      onClick={() => onMove(provider.id, -1)}
                      disabled={busy || !canMoveUp}
                      aria-label={`Subir ${provider.displayName}`}
                      title={
                        canMoveUp ? 'Subir na fila' : 'Só é possível reordenar dentro da categoria'
                      }
                      className="p-1.5 text-slate-400 hover:text-blue-600 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onMove(provider.id, 1)}
                      disabled={busy || !canMoveDown}
                      aria-label={`Descer ${provider.displayName}`}
                      title={
                        canMoveDown
                          ? 'Descer na fila'
                          : 'Só é possível reordenar dentro da categoria'
                      }
                      className="p-1.5 text-slate-400 hover:text-blue-600 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onMakePrincipal(provider)}
                      disabled={busy}
                      title="Tornar principal (dentro da categoria)"
                      className={BUTTON_CLASS}
                    >
                      <Star className="w-3 h-3" /> Principal
                    </button>
                    <button
                      type="button"
                      onClick={() => onEdit(provider)}
                      disabled={busy}
                      title="Editar"
                      className={BUTTON_CLASS}
                    >
                      <Pencil className="w-3 h-3" /> Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => onTest(provider)}
                      disabled={busy || testingId === provider.id}
                      title="Testar conexão"
                      className={BUTTON_CLASS}
                    >
                      {testingId === provider.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Play className="w-3 h-3" />
                      )}
                      Testar
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleEnabled(provider)}
                      disabled={busy}
                      className={BUTTON_CLASS}
                    >
                      {provider.enabled ? 'Desativar' : 'Ativar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(provider)}
                      disabled={busy}
                      title="Excluir provedor"
                      className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-40 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
