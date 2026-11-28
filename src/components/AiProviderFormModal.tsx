import { Loader2, Search, X } from 'lucide-react';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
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
    baseUrl?: string | null;
    preset?: string | null;
    apiKey: string;
  }) => Promise<AiProviderModelsResult>;
  onClose: () => void;
}

interface FormState {
  displayName: string;
  presetId: string | null;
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
  presetId: null,
  kind: 'openai_compatible',
  model: '',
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

  const presetList = useMemo(() => presets?.presets || [], [presets]);

  const activePreset = useMemo(
    () => presetList.find((p) => p.id === form.presetId) ?? null,
    [form.presetId, presetList],
  );

  const requiresKey = useMemo(() => activePreset?.requiresApiKey ?? true, [activePreset]);

  const hasConnection = useMemo(
    () => form.kind === 'gemini' || Boolean(form.presetId) || Boolean(form.baseUrl.trim()),
    [form.kind, form.presetId, form.baseUrl],
  );

  const presetModelOptions = useMemo(
    () => (activePreset ? activePreset.models : []),
    [activePreset],
  );
  const allModelOptions = useMemo(
    () => [...new Set([...discoveredModels, ...presetModelOptions])],
    [discoveredModels, presetModelOptions],
  );

  const loadModels = useCallback(
    async (apiKey: string) => {
      const key = apiKey.trim();
      if (!hasConnection) {
        setError('Escolha um provedor comum ou informe a URL base da API antes de buscar modelos.');
        return;
      }
      const signature = `${form.kind}|${form.baseUrl.trim()}|${form.presetId ?? ''}|${key}`;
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
          preset: form.presetId ?? null,
          apiKey: key,
        });
        if (seq !== discoverySeq.current) return;
        discoveryCache.current.set(signature, result.models);
        setDiscoveredModels(result.models);
        setDiscoverySource(result.source);
        if (result.models.length > 0) {
          const defaultModel = presetModelOptions[0] ?? '';
          const firstModel = result.models[0];
          if (firstModel) {
            setForm((prev) =>
              !prev.model.trim() || prev.model === defaultModel
                ? { ...prev, model: firstModel }
                : prev,
            );
          }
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
    },
    [form.kind, form.baseUrl, form.presetId, hasConnection, presetModelOptions, onDiscoverModels],
  );

  const handlePresetChange = (id: string) => {
    const preset = presetList.find((p) => p.id === id) ?? null;
    if (!preset) {
      setForm((prev) => ({ ...prev, presetId: null }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      presetId: preset.id,
      kind: preset.kind,
      baseUrl: preset.baseUrl ?? '',
      model: preset.models[0] ?? prev.model,
      isRouter: preset.router ?? prev.isRouter,
    }));
    setDiscoveredModels([]);
    setDiscoverySource(null);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (form.displayName.trim().length < 2 || form.model.trim().length < 2) {
      setError('Informe nome de exibição e modelo.');
      return;
    }
    if (!initial && requiresKey && form.apiKey.trim().length < 4) {
      setError('Cole a chave de API antes de adicionar o provedor.');
      return;
    }
    if (form.kind === 'openai_compatible' && !form.baseUrl.trim() && !form.presetId) {
      setError('Escolha um provedor comum ou informe a URL base da API.');
      return;
    }
    setError(null);
    onSave({
      displayName: form.displayName.trim(),
      kind: form.kind,
      model: form.model.trim(),
      baseUrl: form.kind === 'openai_compatible' ? form.baseUrl.trim() : null,
      preset: form.presetId ?? null,
      ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
      tier: form.tier,
      priority: form.priority,
      enabled: form.enabled,
      isRouter: form.isRouter,
      timeoutMs: form.timeoutMs,
      maxOutputTokens: form.maxOutputTokens,
    });
  };

  const titleId = useId();
  const containerRef = useDialogA11y<HTMLFormElement>(open, onClose);

  // Inicializa o formulário quando o modal abre. Executado incondicionalmente
  // para manter a ordem de hooks estável entre renders (evita erro de hooks do Fast Refresh).
  useEffect(() => {
    if (!open) return;
    setError(null);
    setDiscovering(false);
    setDiscoveredModels([]);
    setDiscoverySource(null);
    discoveryCache.current.clear();
    discoveryInFlight.current.clear();
    discoverySeq.current += 1;
    if (initial) {
      const preset = presetList.find((p) => p.id === initial.preset) ?? null;
      setForm({
        displayName: initial.displayName,
        presetId: preset?.id ?? null,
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
      });
    } else {
      setForm({ ...EMPTY_FORM });
    }
  }, [open, initial, presetList]);

  const slug = useMemo(() => slugify(form.displayName), [form.displayName]);

  if (!open) return null;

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
              {initial
                ? 'A chave salva não é exibida. Deixe em branco para manter a atual.'
                : 'Escolha um provedor comum e cole a chave; provedores sem chave (ex.: Ollama) não exigem API key.'}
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

        {/* 1. Provedor (preset comum) */}
        <section className="space-y-4 rounded-lg border border-slate-200 dark:border-slate-800 p-4">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            1. Provedor
          </h4>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Provedor comum (preset)
              </span>
              <select
                value={form.presetId ?? ''}
                onChange={(e) => handlePresetChange(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">Escolha um provedor…</option>
                {presetList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                    {p.router ? ' (agregador)' : ''}
                    {!p.requiresApiKey ? ' · sem chave' : ''}
                  </option>
                ))}
              </select>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                O provedor define o tipo, URL base e modelos sugeridos.
                {presetList.length === 0 && ' (carregando predefinições…)'}
              </span>
            </label>
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Nome de exibição
              </span>
              <input
                value={form.displayName}
                onChange={(e) => setForm((prev) => ({ ...prev, displayName: e.target.value }))}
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

        {/* 2. Conexão com a API */}
        <section className="space-y-4 rounded-lg border border-slate-200 dark:border-slate-800 p-4">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            2. Conexão com a API
          </h4>

          {!activePreset && (
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Tipo de provedor
              </span>
              <select
                value={form.kind}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, kind: e.target.value as AiProviderKind }))
                }
                className={INPUT_CLASS}
              >
                <option value="gemini">Gemini (SDK oficial)</option>
                <option value="openai_compatible">Compatível com OpenAI / agregador</option>
              </select>
            </label>
          )}

          {activePreset ? (
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Tipo de provedor
              </span>
              <div className={INPUT_CLASS}>
                {activePreset.kind === 'gemini' ? 'Gemini (SDK oficial)' : 'OpenAI compatível'}
              </div>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                Definido pelo preset: {activePreset.label}
              </span>
            </div>
          ) : null}

          {form.kind === 'openai_compatible' && !activePreset && (
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                URL base da API
              </span>
              <input
                type="text"
                value={form.baseUrl}
                onChange={(e) => setForm((prev) => ({ ...prev, baseUrl: e.target.value }))}
                onBlur={() => void loadModels(form.apiKey)}
                placeholder="https://openrouter.ai/api/v1"
                className={`${INPUT_CLASS} font-mono-num`}
              />
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                URL completa (HTTPS público, Ollama local ou loopback liberado no servidor).
              </span>
            </label>
          )}
          {activePreset && activePreset.baseUrl && (
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                URL base da API
              </span>
              <div className={`${INPUT_CLASS} font-mono-num text-slate-500 dark:text-slate-400`}>
                {activePreset.baseUrl}
              </div>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                Vem do preset selecionado.
              </span>
            </div>
          )}

          <label className="block space-y-1.5">
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Chave de API {initial && '(deixe em branco para manter a atual)'}
              {!requiresKey && ' — opcional'}
            </span>
            <div className="flex gap-2">
              <input
                type="password"
                autoComplete="off"
                value={form.apiKey}
                onChange={(e) => setForm((prev) => ({ ...prev, apiKey: e.target.value }))}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  if (pasted) void loadModels(pasted);
                }}
                onBlur={() => void loadModels(form.apiKey)}
                placeholder={
                  initial
                    ? initial.keyHint || 'Chave já salva'
                    : requiresKey
                      ? 'Cole sua chave aqui'
                      : 'Chave opcional (cole se exigida)'
                }
                disabled={!requiresKey && !form.apiKey && !initial}
                className={`${INPUT_CLASS} font-mono-num`}
              />
              <button
                type="button"
                onClick={() => void loadModels(form.apiKey)}
                disabled={discovering || busy || !hasConnection}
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
            {!requiresKey && !form.apiKey && !initial && (
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                Este provedor não exige chave; o campo fica vazio.
              </span>
            )}
          </label>
        </section>

        {/* 3. Modelo e ajustes */}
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
                  if (e.target.value) setForm((prev) => ({ ...prev, model: e.target.value }));
                }}
                className={INPUT_CLASS}
              >
                <option value="">Selecione um modelo da lista…</option>
                {allModelOptions.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            )}
            <input
              value={form.model}
              onChange={(e) => setForm((prev) => ({ ...prev, model: e.target.value }))}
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
            {presetModelOptions.length > 0 && discoveredModels.length === 0 && (
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                Modelos sugeridos pelo preset.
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
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, tier: e.target.value as AiProviderTier }))
                }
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
                onChange={(e) => setForm((prev) => ({ ...prev, priority: Number(e.target.value) }))}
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
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, timeoutMs: Number(e.target.value) }))
                }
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
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, maxOutputTokens: Number(e.target.value) }))
                }
                className={INPUT_CLASS}
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-4">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm((prev) => ({ ...prev, enabled: e.target.checked }))}
                className="h-4 w-4 rounded border-slate-300 accent-blue-600"
              />
              Habilitado no roteador
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.isRouter}
                onChange={(e) => setForm((prev) => ({ ...prev, isRouter: e.target.checked }))}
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
