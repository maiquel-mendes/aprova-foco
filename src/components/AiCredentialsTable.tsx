import { Copy, KeyRound, Loader2, Play } from 'lucide-react';
import type React from 'react';
import { credentialLabel } from '../lib/ai-provider-ordering';
import type { AiProviderItem } from '../types';

interface AiCredentialsTableProps {
  providers: AiProviderItem[];
  loading: boolean;
  error: string | null;
  busy: boolean;
  testingId: string | null;
  onRetry: () => void;
  onReplaceKey: (provider: AiProviderItem) => void;
  onTest: (provider: AiProviderItem) => void;
  onCopySecretRef: (name: string) => void;
}

const BUTTON_CLASS =
  'inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer';

export const AiCredentialsTable: React.FC<AiCredentialsTableProps> = ({
  providers,
  loading,
  error,
  busy,
  testingId,
  onRetry,
  onReplaceKey,
  onTest,
  onCopySecretRef,
}) => {
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
      <div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Chaves e credenciais
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          A chave colada é cifrada no banco (AES-256-GCM) e nunca volta em uma resposta, log ou área
          de transferência. O nome da variável legado pode ser copiado — seu valor, nunca.
        </p>
      </div>

      {loading && (
        <div className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" /> Carregando credenciais...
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

      {!loading && !error && providers.length === 0 && (
        <div className="mt-5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
          Nenhuma credencial cadastrada.
        </div>
      )}

      {!loading && !error && providers.length > 0 && (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm text-left">
            <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 pr-4">Provedor</th>
                <th className="py-2.5 pr-4">Estado da chave</th>
                <th className="py-2.5 pr-4">Último teste</th>
                <th className="py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {providers.map((provider) => (
                <tr key={provider.id}>
                  <td className="py-3 pr-4">
                    <p className="font-medium text-slate-900 dark:text-slate-100">
                      {provider.displayName}
                    </p>
                    <p className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                      {provider.slug}
                      {provider.secretRef ? ` · env: ${provider.secretRef}` : ''}
                    </p>
                  </td>
                  <td className="py-3 pr-4">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
                      <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                      {credentialLabel(provider)}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {provider.keyHint ? `Sufixo: ${provider.keyHint}` : 'Sem sufixo registrado'}
                    </p>
                  </td>
                  <td className="py-3 pr-4 text-xs text-slate-600 dark:text-slate-300">
                    {provider.lastTestStatus === 'ok'
                      ? 'Conectado'
                      : provider.lastTestStatus === 'error'
                        ? 'Falhou'
                        : 'Nunca testado'}
                  </td>
                  <td className="py-3">
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => onReplaceKey(provider)}
                        disabled={busy}
                        className={BUTTON_CLASS}
                      >
                        <KeyRound className="w-3 h-3" /> Substituir
                      </button>
                      <button
                        type="button"
                        onClick={() => onTest(provider)}
                        disabled={busy || testingId === provider.id}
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
                        onClick={() => onCopySecretRef(provider.secretRef ?? '')}
                        disabled={busy || !provider.secretRef}
                        title={
                          provider.secretRef
                            ? `Copiar apenas o nome da variável ${provider.secretRef}`
                            : 'Este provedor não usa variável de ambiente legada'
                        }
                        className={BUTTON_CLASS}
                      >
                        <Copy className="w-3 h-3" /> Copiar nome da variável
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
