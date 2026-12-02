import type React from 'react';
import { connectionLabel } from '../lib/ai-provider-ordering';
import type { AiProviderItem } from '../types';

interface AiConnectionBadgeProps {
  provider: AiProviderItem;
}

/** Estado de conexão unificado: última resposta do endpoint `:id/test`. */
export const AiConnectionBadge: React.FC<AiConnectionBadgeProps> = ({ provider }) => {
  const testedAt = provider.lastTestedAt
    ? new Date(provider.lastTestedAt).toLocaleString('pt-BR')
    : null;
  const failed = provider.lastTestStatus === 'error';

  return (
    <div className="space-y-1">
      {provider.lastTestStatus === 'ok' ? (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          {connectionLabel(provider)}
        </span>
      ) : failed ? (
        <span
          className="inline-flex items-center gap-1.5 rounded-full bg-red-100 dark:bg-red-950/50 px-2.5 py-1 text-[11px] font-semibold text-red-800 dark:text-red-300"
          title={provider.lastTestError || undefined}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
          {connectionLabel(provider)}
        </span>
      ) : (
        <span className="inline-flex items-center rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          {connectionLabel(provider)}
        </span>
      )}
      {failed && provider.lastTestError && (
        <p
          className="max-w-xl text-[11px] leading-snug text-red-700 dark:text-red-400"
          title={provider.lastTestError}
        >
          {provider.lastTestError}
        </p>
      )}
      {testedAt && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">Testado em {testedAt}</p>
      )}
    </div>
  );
};
