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
}

interface DuplicateItem {
  id: string;
  questionId: string;
  candidateId: string;
  questionCode: string;
  candidateCode: string;
  questionStatement: string;
  candidateStatement: string;
  score: number;
  decision: string;
}

interface QuestionReviewPanelProps {
  onReviewed?: () => void;
}

const WARNING_LABELS: Record<string, string> = {
  AI_DIVERGENCE: 'A IA divergiu do gabarito',
  LOW_CONFIDENCE: 'Baixa confiança na resposta inferida',
  DUPLICATE_CANDIDATE: 'Possível duplicata',
  NO_ANSWER_KEY: 'Sem gabarito enviado',
};

export const QuestionReviewPanel: React.FC<QuestionReviewPanelProps> = ({ onReviewed }) => {
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [duplicateBusyId, setDuplicateBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [data, duplicateData] = await Promise.all([
        apiFetch<{ items: ReviewItem[] }>('/api/v1/questions/review-queue'),
        apiFetch<{ items: DuplicateItem[] }>('/api/v1/questions/duplicates'),
      ]);
      setItems(data.items || []);
      setDuplicates(duplicateData.items || []);
      setSelectedIds(new Set());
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

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const isSelected = (id: string) => selectedIds.has(id);

  const toggleSelectAll = () => {
    if (selectedIds.size === items.length && items.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((i) => i.id)));
    }
  };

  const decide = async (item: ReviewItem, action: 'answer' | 'approved' | 'rejected') => {
    if (busyId || batchBusy) return;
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

  const decideDuplicate = async (duplicate: DuplicateItem, decision: 'merge' | 'keep_both') => {
    if (busyId || batchBusy || duplicateBusyId) return;
    setDuplicateBusyId(duplicate.id);
    setMessage(null);
    try {
      await apiFetch(`/api/v1/questions/duplicates/${duplicate.id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      await load();
      onReviewed?.();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Erro ao decidir duplicata.');
    } finally {
      setDuplicateBusyId(null);
    }
  };

  const decideBatch = async (decision: 'approved' | 'rejected' | 'in_review') => {
    if (batchBusy || selectedIds.size === 0) return;
    setBatchBusy(true);
    setMessage(null);
    try {
      const data = await apiFetch<{
        results: Array<
          { id: string; status: string; version: number } | { id: string; error: string }
        >;
        processed: number;
      }>('/api/v1/questions/review/batch', {
        method: 'POST',
        body: JSON.stringify({ questionIds: Array.from(selectedIds), decision }),
      });
      const errors = data.results.filter((r) => 'error' in r).length;
      if (errors > 0) {
        setMessage(`${data.processed} questões processadas, ${errors} com erro.`);
      } else {
        setMessage(
          `${data.processed} questão(ões) ${decision === 'approved' ? 'aprovada(s)' : 'rejeitada(s)'} com sucesso.`,
        );
      }
      await load();
      onReviewed?.();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Erro na revisão em lote.');
    } finally {
      setBatchBusy(false);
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
            A resposta só entra em simulados e XP após aprovação de um administrador ou editor.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading || batchBusy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className="w-4 h-4" /> Atualizar
        </button>
        {items.length > 0 && (
          <button
            type="button"
            onClick={() => void toggleSelectAll()}
            disabled={loading || batchBusy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            {selectedIds.size === items.length ? (
              <>
                <X className="w-3 h-3" /> Desmarcar Todas
              </>
            ) : (
              <>
                <Check className="w-3 h-3" /> Selecionar Todas
              </>
            )}
          </button>
        )}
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
        <>
          {selectedIds.size > 0 && (
            <div className="rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/30 px-3 py-2.5 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                {selectedIds.size} questão(ões) selecionada(s)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => void decideBatch('approved')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" /> Aprovar selecionadas
                </button>
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => void decideBatch('rejected')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-700 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" /> Rejeitar selecionadas
                </button>
              </div>
            </div>
          )}
          <ul className="space-y-3">
            {items.map((item) => {
              const decisionDisabled = Boolean(busyId || batchBusy);
              const normalizedAnswer = String(item.correctOption ?? '')
                .trim()
                .toUpperCase();
              const options = Array.isArray(item.optionsJson) ? item.optionsJson : [];
              const isSelectedItem = isSelected(item.id);
              return (
                <li
                  key={item.id}
                  className={`rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2 ${
                    isSelectedItem
                      ? 'bg-indigo-50 dark:bg-indigo-950/20 ring-1 ring-indigo-200 dark:ring-indigo-800'
                      : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <input
                      type="checkbox"
                      checked={isSelectedItem}
                      onChange={() => void toggleSelect(item.id)}
                      className="rounded border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-950 text-indigo-600 dark:text-indigo-400 focus:ring-indigo-500"
                    />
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
                      Nenhuma alternativa estruturada enviada; confira se o enunciado traz as
                      opções.
                    </p>
                  )}
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Resposta considerada: {item.correctOption}
                    {item.aiSuggestion && ` · sugestão da IA: ${item.aiSuggestion}`}
                    {item.answerConfidence !== null &&
                      ` · confiança: ${Math.round(item.answerConfidence * 100)}%`}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isSelectedItem}
                        onChange={(e) => {
                          e.stopPropagation();
                          void toggleSelect(item.id);
                        }}
                        className="rounded border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-950 text-indigo-600 dark:text-indigo-400 focus:ring-indigo-500"
                      />
                      <span className="text-xs text-slate-500 dark:text-slate-400">Selecionar</span>
                    </label>
                    <button
                      type="button"
                      disabled={decisionDisabled}
                      onClick={() => void decide(item, 'answer')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCheck className="w-4 h-4" /> Aprovar resposta
                    </button>
                    <button
                      type="button"
                      disabled={decisionDisabled}
                      onClick={() => void decide(item, 'approved')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="w-4 h-4" /> Aprovar questão
                    </button>
                    <button
                      type="button"
                      disabled={decisionDisabled}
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
        </>
      )}

      {duplicates.length > 0 && (
        <section className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20 p-4 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
              Possíveis duplicatas ({duplicates.length})
            </h3>
            <p className="text-xs text-amber-800 dark:text-amber-300">
              Similaridade calculada no mesmo escopo (banca, carreira e disciplina). Mesclar arquiva
              a questão mais recente e registra a decisão na auditoria.
            </p>
          </div>
          <ul className="space-y-3">
            {duplicates.map((duplicate) => (
              <li
                key={duplicate.id}
                className="rounded-lg border border-amber-200 dark:border-amber-900 bg-white dark:bg-slate-900 p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.5 font-semibold text-amber-800 dark:text-amber-200">
                    {Math.round(duplicate.score * 100)}% similar
                  </span>
                  <span className="font-mono-num text-slate-600 dark:text-slate-300">
                    {duplicate.questionCode} ↔ {duplicate.candidateCode}
                  </span>
                </div>
                <p className="line-clamp-2 text-xs text-slate-700 dark:text-slate-200">
                  <span className="font-semibold">Original:</span> {duplicate.questionStatement}
                </p>
                <p className="line-clamp-2 text-xs text-slate-700 dark:text-slate-200">
                  <span className="font-semibold">Candidata:</span> {duplicate.candidateStatement}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={Boolean(busyId || batchBusy || duplicateBusyId)}
                    onClick={() => void decideDuplicate(duplicate, 'merge')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" /> Mesclar
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyId || batchBusy || duplicateBusyId)}
                    onClick={() => void decideDuplicate(duplicate, 'keep_both')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" /> Manter ambas
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
};
