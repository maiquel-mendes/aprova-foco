import { Bot, Copy, KeyRound, Loader2, Pencil, Play, Settings2, Trash2 } from 'lucide-react';
import type React from 'react';
import { credentialLabel } from '../lib/ai-provider-ordering';
import type { AiProviderItem } from '../types';
import { AiConnectionBadge } from './AiConnectionBadge';

interface AiProviderCardProps {
  provider: AiProviderItem | null;
  loading: boolean;
  error: string | null;
  busy: boolean;
  testingId: string | null;
  onRetry: () => void;
  onAdd: () => void;
  onEdit: (provider: AiProviderItem) => void;
  onChoosePrincipal: () => void;
  onTest: (provider: AiProviderItem) => void;
  onReplaceKey: (provider: AiProviderItem) => void;
  onRemoveKey: (provider: AiProviderItem) => void;
  onCopySecretRef: (name: string) => void;
  onToggleEnabled: (provider: AiProviderItem) => void;
}

const BUTTON_CLASS =
  'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer';

export const AiProviderCard: React.FC<AiProviderCardProps> = ({
  provider,
  loading,
  error,
  busy,
  testingId,
  onRetry,
  onAdd,
  onEdit,
  onChoosePrincipal,
  onTest,
  onReplaceKey,
  onRemoveKey,
  onCopySecretRef,
  onToggleEnabled,
}) => {
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Modelo principal
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            O provedor que responde primeiro. Gratuitos têm preferência; backups assumem quando ele
            falha ou atinge o limite.
          </p>
        </div>
        {provider && (
          <button
            type="button"
            onClick={onChoosePrincipal}
            disabled={busy}
            className={BUTTON_CLASS}
          >
            <Settings2 className="w-3.5 h-3.5" />
            Trocar principal
          </button>
        )}
      </div>

      {loading && (
        <div className="mt-5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" /> Carregando provedores...
        </div>
      )}

      {!loading && error && (
        <div className="mt-5 flex flex-col gap-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-sm text-red-700 dark:text-red-300 sm:flex-row sm:items-center sm:justify-between">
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

      {!loading && !error && !provider && (
        <div className="mt-5 flex flex-col items-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-4 py-10 text-center">
          <Bot className="w-6 h-6 text-slate-400" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Nenhum provedor configurado
          </p>
          <p className="max-w-md text-xs text-slate-500 dark:text-slate-400">
            Cadastre um provedor com chave de API para habilitar o roteador com fallback.
          </p>
          <button
            type="button"
            onClick={onAdd}
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
          >
            Adicionar provedor
          </button>
        </div>
      )}

      {!loading && !error && provider && (
        <div className="mt-5 space-y-5">
          <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/25 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Bot className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {provider.displayName}
              </span>
              <span className="rounded bg-white dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                {provider.tier === 'free' ? 'Gratuito' : 'Pago'}
              </span>
              {provider.isRouter && (
                <span className="rounded bg-purple-100 dark:bg-purple-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-purple-700 dark:text-purple-300">
                  Agregador
                </span>
              )}
              {!provider.enabled && (
                <span className="rounded bg-amber-100 dark:bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                  Desativado — fora da fila
                </span>
              )}
            </div>
            <p className="mt-2 font-mono-num text-sm text-slate-700 dark:text-slate-200">
              {provider.model}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {provider.kind === 'gemini' ? 'Gemini (SDK oficial)' : 'OpenAI compatível'}
              {provider.applications.length > 0 && ` · atende: ${provider.applications.join(', ')}`}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Conexão
              </p>
              <AiConnectionBadge provider={provider} />
            </div>
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Credencial
              </p>
              <p className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
                <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                {credentialLabel(provider)}
              </p>
              <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                A chave é cifrada (AES-256-GCM) e nunca é exibida ou devolvida pela API.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => onEdit(provider)}
              disabled={busy}
              className={BUTTON_CLASS}
            >
              <Pencil className="w-3.5 h-3.5" /> Editar
            </button>
            <button
              type="button"
              onClick={() => onTest(provider)}
              disabled={busy || testingId === provider.id}
              className={BUTTON_CLASS}
            >
              {testingId === provider.id ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {testingId === provider.id ? 'Testando...' : 'Testar agora'}
            </button>
            <button
              type="button"
              onClick={() => onReplaceKey(provider)}
              disabled={busy}
              className={BUTTON_CLASS}
            >
              <KeyRound className="w-3.5 h-3.5" /> Substituir chave
            </button>
            <button
              type="button"
              onClick={() => onRemoveKey(provider)}
              disabled={busy || !provider.configured}
              className={BUTTON_CLASS}
            >
              <Trash2 className="w-3.5 h-3.5" /> Remover chave
            </button>
            {provider.secretRef && (
              <button
                type="button"
                onClick={() => onCopySecretRef(provider.secretRef ?? '')}
                disabled={busy}
                title={`Copiar apenas o nome da variável ${provider.secretRef}`}
                className={BUTTON_CLASS}
              >
                <Copy className="w-3.5 h-3.5" /> Copiar nome da variável
              </button>
            )}
            <button
              type="button"
              onClick={() => onToggleEnabled(provider)}
              disabled={busy}
              className={BUTTON_CLASS}
            >
              {provider.enabled ? 'Desativar' : 'Ativar'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
