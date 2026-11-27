import { Check, CheckCheck, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

interface ReviewItem {
  id: string;
  code: string;
  statement: string;
  status: string;
  origin: string;
  sourceKind: string;
  answerOrigin: string | null;
  answerConfidence: number | null;
  aiSuggestion: string | null;
  correctOption: string;
  optionsJson: { key: string; text: string }[];
  warnings: string[];
  createdAt: string;
  createdByUserId: string | null;
  batchCreatedBy: string | null;
}

interface QuestionReviewPanelProps {
  currentUserId: string;
  onReviewed?: () => void;
}

const WARNING_LABELS: Record<string, string> = {
  AI_DIVERGENCE: 'A IA divergiu do gabarito',
  LOW_CONFIDENCE: 'Baixa confiança na resposta inferida',
  DUPLICATE_CANDIDATE: 'Possível duplicata',
  NO_ANSWER_KEY: 'Sem gabarito enviado',
};

export const QuestionReviewPanel: React.FC<QuestionReviewPanelProps> = ({
  currentUserId,
  onReviewed,
}) => {
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ items: ReviewItem[] }>('/api/v1/questions/review-queue');
      setItems(data.items || []);
      setMessage(null);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Erro ao carregar a fila de curadoria.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (item: ReviewItem, action: 'answer' | 'approved' | 'rejected') => {
    if (busyId) return;
    setBusyId(item.id);
    setMessage(null);
    try {
      const path =
        action === 'answer'
          ? `/api/v1/questions/${item.id}/approve-answer`
          : `/api/v1/questions/${item.id}/review`;
      await apiFetch(path, {
        method: 'POST',
        body: JSON.stringify(action === 'answer' ? {} : { decision: action }),
      });
      await load();
      onReviewed?.();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Erro ao registrar decisão.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Fila de curadoria
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            A resposta só entra em simulados e XP após aprovação de um curador diferente do autor.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" /> Atualizar
        </button>
      </header>

      {message && (
        <p className="rounded-lg bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          {message}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Carregando fila…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Nenhuma questão aguardando curadoria.
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => {
            const isOwnItem =
              Boolean(currentUserId) &&
              (item.createdByUserId === currentUserId || item.batchCreatedBy === currentUserId);
            const decisionDisabled = busyId === item.id || isOwnItem;
            const normalizedAnswer = String(item.correctOption ?? '')
              .trim()
              .toUpperCase();
            const options = Array.isArray(item.optionsJson) ? item.optionsJson : [];
            return (
              <li
                key={item.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
                    {item.code}
                  </span>
                  <span className="rounded bg-amber-100 dark:bg-amber-950/50 px-1.5 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                    {item.status}
                  </span>
                  {item.sourceKind === 'estudo' && (
                    <span className="rounded bg-purple-100 dark:bg-purple-950/50 px-1.5 py-0.5 font-semibold text-purple-700 dark:text-purple-300">
                      Fonte de estudo · Doutrina
                    </span>
                  )}
                  {item.warnings.map((warning) => (
                    <span
                      key={warning}
                      className="rounded bg-red-100 dark:bg-red-950/50 px-1.5 py-0.5 font-semibold text-red-700 dark:text-red-300"
                    >
                      {WARNING_LABELS[warning] || warning}
                    </span>
                  ))}
                </div>
                <p className="whitespace-pre-line text-sm text-slate-700 dark:text-slate-200">
                  {item.statement}
                </p>
                {options.length > 0 ? (
                  <ul className="space-y-1.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 p-3">
                    {options.map((option) => {
                      const key = String(option.key ?? '')
                        .trim()
                        .toUpperCase();
                      const isAnswer = key === normalizedAnswer;
                      const isAiSuggestion =
                        key ===
                        String(item.aiSuggestion ?? '')
                          .trim()
                          .toUpperCase();
                      return (
                        <li
                          key={option.key}
                          className={`flex flex-wrap items-start gap-2 text-sm ${
                            isAnswer
                              ? 'font-semibold text-emerald-800 dark:text-emerald-200'
                              : 'text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <span className="font-mono-num font-semibold">{option.key})</span>
                          <span className="min-w-0 flex-1">{option.text}</span>
                          {isAnswer && (
                            <span className="rounded bg-emerald-100 dark:bg-emerald-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                              Resposta
                            </span>
                          )}
                          {isAiSuggestion && (
                            <span className="rounded bg-purple-100 dark:bg-purple-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-purple-700 dark:text-purple-300">
                              Sugestão da IA
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Nenhuma alternativa estruturada enviada; confira se o enunciado traz as opções.
                  </p>
                )}
                {isOwnItem && (
                  <p
                    id={`review-block-${item.id}`}
                    className="rounded-lg bg-sky-50 dark:bg-sky-950/40 px-3 py-2 text-xs text-sky-800 dark:text-sky-200"
                  >
                    Você é o autor deste item ou do lote. A revisão independente exige outro
                    administrador/editor para aprovar.
                  </p>
                )}
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Resposta considerada: {item.correctOption}
                  {item.aiSuggestion && ` · sugestão da IA: ${item.aiSuggestion}`}
                  {item.answerConfidence !== null &&
                    ` · confiança: ${Math.round(item.answerConfidence * 100)}%`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={decisionDisabled}
                    aria-describedby={isOwnItem ? `review-block-${item.id}` : undefined}
                    title={
                      isOwnItem
                        ? 'Peça a outro administrador/editor para revisar este item.'
                        : undefined
                    }
                    onClick={() => void decide(item, 'answer')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCheck className="w-4 h-4" /> Aprovar resposta
                  </button>
                  <button
                    type="button"
                    disabled={decisionDisabled}
                    aria-describedby={isOwnItem ? `review-block-${item.id}` : undefined}
                    title={
                      isOwnItem
                        ? 'Peça a outro administrador/editor para revisar este item.'
                        : undefined
                    }
                    onClick={() => void decide(item, 'approved')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 disabled:opacity-50 cursor-pointer"
                  >
                    <Check className="w-4 h-4" /> Aprovar questão
                  </button>
                  <button
                    type="button"
                    disabled={decisionDisabled}
                    aria-describedby={isOwnItem ? `review-block-${item.id}` : undefined}
                    title={
                      isOwnItem
                        ? 'Peça a outro administrador/editor para revisar este item.'
                        : undefined
                    }
                    onClick={() => void decide(item, 'rejected')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-700 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 cursor-pointer"
                  >
                    <X className="w-4 h-4" /> Rejeitar
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
