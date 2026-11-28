import { Loader2, Search, X } from 'lucide-react';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import type {
  AiProviderItem,
  AiProviderKind,
  AiProviderModelsResult,
  AiProviderMutation,
  AiProviderPresets,
  AiProviderTier,
} from '../types';

interface AiProviderFormModalProps {
  open: boolean;
  initial: AiProviderItem | null;
  presets: AiProviderPresets | null;
  busy?: boolean;
  onSave: (payload: AiProviderMutation) => void;
  onDiscoverModels: (input: {
    kind: AiProviderKind;
    baseUrl: string | null;
    apiKey: string;
  }) => Promise<AiProviderModelsResult>;
  onClose: () => void;
}

interface FormState {
  displayName: string;
  kind: AiProviderKind;
  model: string;
  baseUrl: string;
  apiKey: string;
  tier: AiProviderTier;
  priority: number;
  enabled: boolean;
  isRouter: boolean;
  timeoutMs: number;
  maxOutputTokens: number;
}

const EMPTY_FORM: FormState = {
  displayName: '',
  kind: 'gemini',
  model: 'gemini-4-hydrogen',
  baseUrl: '',
  apiKey: '',
  tier: 'free',
  priority: 0,
  enabled: true,
  isRouter: false,
  timeoutMs: 20000,
  maxOutputTokens: 16384,
};

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400';

/** Espelho do slugify do servidor, apenas para preview imediato. */
function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

export const AiProviderFormModal: React.FC<AiProviderFormModalProps> = ({
  open,
  initial,
  presets,
  busy = false,
  onSave,
  onDiscoverModels,
  onClose,
}) => {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);
  const [discoverySource, setDiscoverySource] = useState<string | null>(null);
  const discoveryCache = useRef(new Map<string, string[]>());
  const discoveryInFlight = useRef(new Set<string>());
  const discoverySeq = useRef(0);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setDiscovering(false);
    setDiscoveredModels([]);
    setDiscoverySource(null);
    discoveryCache.current.clear();
    discoveryInFlight.current.clear();
    discoverySeq.current += 1;
    setForm(
      initial
        ? {
            displayName: initial.displayName,
            kind: initial.kind,
            model: initial.model,
            baseUrl: initial.baseUrl || '',
            apiKey: '',
            tier: initial.tier,
            priority: initial.priority,
            enabled: initial.enabled,
            isRouter: initial.isRouter,
            timeoutMs: initial.timeoutMs,
            maxOutputTokens: initial.maxOutputTokens,
          }
        : { ...EMPTY_FORM },
    );
  }, [open, initial]);

  const slug = useMemo(() => slugify(form.displayName), [form.displayName]);
  const modelSuggestions = presets?.models[form.kind] || [];
  const localBaseUrls = (presets?.baseUrls || [])
    .filter((preset) => preset.label.startsWith('Local autorizado:'))
    .map((preset) => preset.value);
  const allModelOptions = useMemo(
    () => [...new Set([...discoveredModels, ...modelSuggestions])],
    [discoveredModels, modelSuggestions],
  );
  const titleId = useId();
  const containerRef = useDialogA11y<HTMLFormElement>(open, onClose);

  if (!open) return null;

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleKindChange = (kind: AiProviderKind) => {
    setForm((prev) => ({
      ...prev,
      kind,
      baseUrl: kind === 'gemini' ? '' : prev.baseUrl,
      model: presets?.models[kind]?.[0] || prev.model,
      isRouter: kind === 'gemini' ? false : prev.isRouter,
    }));
    setDiscoveredModels([]);
    setDiscoverySource(null);
  };

  const loadModels = async (apiKey: string) => {
    const key = apiKey.trim();
    if (key.length < 4) return;
    if (form.kind === 'openai_compatible' && !form.baseUrl.trim()) {
      setError('Informe a URL base antes de buscar os modelos.');
      return;
    }
    const signature = `${form.kind}|${form.baseUrl.trim()}|${key}`;
    const cached = discoveryCache.current.get(signature);
    if (cached) {
      setDiscoveredModels(cached);
      setError(null);
      return;
    }
    if (discoveryInFlight.current.has(signature)) return;
    discoveryInFlight.current.add(signature);
    const seq = ++discoverySeq.current;
    setDiscovering(true);
    setError(null);
    try {
      const result = await onDiscoverModels({
        kind: form.kind,
        baseUrl: form.kind === 'openai_compatible' ? form.baseUrl.trim() : null,
        apiKey: key,
      });
      if (seq !== discoverySeq.current) return;
      discoveryCache.current.set(signature, result.models);
      setDiscoveredModels(result.models);
      setDiscoverySource(result.source);
      // Datalist não atualiza o popup de um input já focado em alguns browsers;
      // preencher o modelo também dá feedback visual imediato da descoberta.
      if (result.models.length > 0) {
        const defaultModel = presets?.models[form.kind]?.[0] || '';
        setForm((prev) =>
          !prev.model.trim() || prev.model === defaultModel
            ? { ...prev, model: result.models[0] }
            : prev,
        );
      }
    } catch (err: any) {
      if (seq === discoverySeq.current) {
        setDiscoveredModels([]);
        setError(
          err?.message || 'Não foi possível buscar os modelos. Digite o modelo manualmente.',
        );
      }
    } finally {
      discoveryInFlight.current.delete(signature);
      if (seq === discoverySeq.current) setDiscovering(false);
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (form.displayName.trim().length < 2 || form.model.trim().length < 2) {
      setError('Informe nome de exibição e modelo.');
      return;
    }
    if (!initial && form.apiKey.trim().length < 4) {
      setError('Cole a chave de API antes de adicionar o provedor.');
      return;
    }
    if (form.kind === 'openai_compatible' && !form.baseUrl.trim()) {
      setError('Informe a URL base da API.');
      return;
    }
    setError(null);
    onSave({
      displayName: form.displayName.trim(),
      kind: form.kind,
      model: form.model.trim(),
      baseUrl: form.kind === 'openai_compatible' ? form.baseUrl.trim() : null,
      ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
      tier: form.tier,
      priority: form.priority,
      enabled: form.enabled,
      isRouter: form.isRouter,
      timeoutMs: form.timeoutMs,
      maxOutputTokens: form.maxOutputTokens,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <form
        ref={containerRef}
        onSubmit={handleSubmit}
        className="max-h-[90vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id={titleId} className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {initial ? 'Editar provedor de IA' : 'Novo provedor de IA'}
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Cole a chave uma vez: ela fica criptografada no banco e não aparece mais na lista.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Fechar formulário"
            className="cursor-pointer p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <section className="space-y-4 rounded-lg border border-slate-200 dark:border-slate-800 p-4">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            1. Identificação
          </h4>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Nome de exibição
              </span>
              <input
                value={form.displayName}
                onChange={(e) => update('displayName', e.target.value)}
                placeholder="Ex.: Groq — Llama 3.3 gratuito"
                className={INPUT_CLASS}
              />
            </label>
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Identificador gerado automaticamente
              </span>
              <div className={`${INPUT_CLASS} font-mono-num text-slate-500 dark:text-slate-400`}>
                {slug || '—'}
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-4 rounded-lg border border-slate-200 dark:border-slate-800 p-4">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            2. Conexão com a API
          </h4>
          <label className="block space-y-1.5">
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Tipo de provedor
            </span>
            <select
              value={form.kind}
              onChange={(e) => handleKindChange(e.target.value as AiProviderKind)}
              className={INPUT_CLASS}
            >
              <option value="gemini">Gemini (SDK oficial)</option>
              <option value="openai_compatible">Compatível com OpenAI / agregador</option>
            </select>
          </label>

          {form.kind === 'openai_compatible' && (
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                URL base da API
              </span>
              <input
                type="text"
                value={form.baseUrl}
                onChange={(e) => {
                  update('baseUrl', e.target.value);
                  setDiscoveredModels([]);
                }}
                onBlur={() => void loadModels(form.apiKey)}
                placeholder="https://openrouter.ai/api/v1"
                className={`${INPUT_CLASS} font-mono-num`}
              />
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                Digite a URL completa. Aceitas: origens HTTPS públicas, Ollama local e URLs de
                loopback liberadas no servidor.
              </span>
              {localBaseUrls.length > 0 && (
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Locais liberados: {localBaseUrls.join(' · ')}
                </span>
              )}
            </label>
          )}

          <label className="block space-y-1.5">
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Chave de API {initial && '(deixe em branco para manter a atual)'}
            </span>
            <div className="flex gap-2">
              <input
                type="password"
                autoComplete="off"
                value={form.apiKey}
                onChange={(e) => update('apiKey', e.target.value)}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  if (pasted) void loadModels(pasted);
                }}
                onBlur={() => void loadModels(form.apiKey)}
                placeholder={initial ? initial.keyHint || 'Chave já salva' : 'Cole sua chave aqui'}
                className={`${INPUT_CLASS} font-mono-num`}
              />
              <button
                type="button"
                onClick={() => void loadModels(form.apiKey)}
                disabled={discovering || busy || form.apiKey.trim().length < 4}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {discovering ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
                Buscar modelos
              </button>
            </div>
            {initial?.configured && (
              <span className="block text-[11px] text-emerald-700 dark:text-emerald-400">
                Chave salva: {initial.keyHint || 'configurada'}
              </span>
            )}
          </label>
        </section>

        <section className="space-y-4 rounded-lg border border-slate-200 dark:border-slate-800 p-4">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            3. Modelo e ajustes
          </h4>
          <label className="block space-y-1.5">
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Modelo
            </span>
            {allModelOptions.length > 0 && (
              <select
                aria-label="Modelos disponíveis"
                value={allModelOptions.includes(form.model) ? form.model : ''}
                onChange={(e) => {
                  if (e.target.value) update('model', e.target.value);
                }}
                className={INPUT_CLASS}
              >
                <option value="">Selecione um modelo da lista...</option>
                {allModelOptions.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            )}
            <input
              value={form.model}
              onChange={(e) => update('model', e.target.value)}
              list="ai-provider-model-options"
              placeholder="Selecione um modelo descoberto ou digite manualmente"
              className={INPUT_CLASS}
            />
            <datalist id="ai-provider-model-options">
              {allModelOptions.map((model) => (
                <option key={model} value={model} />
              ))}
            </datalist>
            {discoveredModels.length > 0 && (
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                {discoveredModels.length} modelos disponíveis em {discoverySource || 'esta API'}.
                Escolha na lista acima ou digite manualmente.
              </span>
            )}
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Categoria
              </span>
              <select
                value={form.tier}
                onChange={(e) => update('tier', e.target.value as AiProviderTier)}
                className={INPUT_CLASS}
              >
                <option value="free">Gratuito (preferido)</option>
                <option value="paid">Pago</option>
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Prioridade dentro da categoria
              </span>
              <input
                type="number"
                min={0}
                max={9999}
                value={form.priority}
                onChange={(e) => update('priority', Number(e.target.value))}
                className={INPUT_CLASS}
              />
            </label>
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Timeout (ms)
              </span>
              <input
                type="number"
                min={2000}
                max={120000}
                step={1000}
                value={form.timeoutMs}
                onChange={(e) => update('timeoutMs', Number(e.target.value))}
                className={INPUT_CLASS}
              />
            </label>
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Máximo de tokens de saída
              </span>
              <input
                type="number"
                min={16}
                max={65536}
                value={form.maxOutputTokens}
                onChange={(e) => update('maxOutputTokens', Number(e.target.value))}
                className={INPUT_CLASS}
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-4">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => update('enabled', e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-blue-600"
              />
              Habilitado no roteador
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.isRouter}
                onChange={(e) => update('isRouter', e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-blue-600"
              />
              É agregador (roteia vários modelos)
            </label>
          </div>
        </section>

        {error && (
          <p className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-3 border-t border-slate-100 dark:border-slate-800 pt-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="cursor-pointer rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy || discovering}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {busy ? 'Salvando...' : initial ? 'Salvar alterações' : 'Adicionar provedor'}
          </button>
        </div>
      </form>
    </div>
  );
};
