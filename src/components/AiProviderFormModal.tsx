import { Loader2, Search, X } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import type {
  AiProviderItem,
  AiProviderKind,
  AiProviderModelsResult,
  AiProviderMutation,
  AiProviderPresets,
  AiProviderTier,
} from '../types';

export type AiProviderQueueRole = 'principal' | 'backup';

interface AiProviderFormModalProps {
  open: boolean;
  initial: AiProviderItem | null;
  initialRole?: AiProviderQueueRole;
  /** Abre o formulário já com um preset autoconfigurável selecionado. */
  initialPreset?: string | null;
  presets: AiProviderPresets | null;
  /** Erro do salvamento no servidor; aparece dentro do modal, acima do banner da view. */
  saveError?: string | null;
  busy?: boolean;
  onSave: (payload: AiProviderMutation, role: AiProviderQueueRole) => void;
  onDiscoverModels: (input: {
    kind: AiProviderKind;
    baseUrl?: string | null;
    preset?: string | null;
    apiKey: string;
    providerId?: string | null;
  }) => Promise<AiProviderModelsResult>;
  onClose: () => void;
}

interface FormState {
  displayName: string;
  presetId: string | null;
  kind: AiProviderKind;
  model: string;
  applicationsText: string;
  baseUrl: string;
  apiKey: string;
  tier: AiProviderTier;
  priority: number;
  enabled: boolean;
  isRouter: boolean;
  role: AiProviderQueueRole;
  timeoutMs: number;
  maxOutputTokens: number;
}

const EMPTY_FORM: FormState = {
  displayName: '',
  presetId: null,
  kind: 'openai_compatible',
  model: '',
  applicationsText: '',
  baseUrl: '',
  apiKey: '',
  tier: 'free',
  priority: 0,
  enabled: true,
  isRouter: false,
  role: 'backup',
  timeoutMs: 20000,
  maxOutputTokens: 16384,
};

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400';
const HELP_CLASS = 'block text-[11px] leading-snug text-slate-500 dark:text-slate-400';
const SECTION_CLASS = 'space-y-4 rounded-lg border border-slate-200 dark:border-slate-800 p-4';
const SECTION_TITLE_CLASS =
  'text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400';
const LABEL_CLASS = 'block text-xs font-semibold text-slate-600 dark:text-slate-300';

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

function parseApplications(value: string): string[] {
  return [
    ...new Set(
      value
        .split(',')
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

/**
 * Assinatura do cache de descoberta: a chave nunca vira índice de Map. O digest
 * é local, temporário e não é gravado, logado nem devolvido. O providerId
 * separa a busca com chave salva da busca com chave recém-digitada.
 */
async function discoverySignature(input: {
  kind: AiProviderKind;
  baseUrl: string;
  preset: string | null;
  apiKey: string;
  providerId: string | null;
}): Promise<string> {
  const raw = `${input.kind}|${input.baseUrl}|${input.preset ?? ''}|${input.apiKey}|${input.providerId ?? ''}`;
  try {
    if (globalThis.crypto?.subtle) {
      const digest = await globalThis.crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(raw),
      );
      return Array.from(new Uint8Array(digest))
        .slice(0, 16)
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Sem Web Crypto, o hash abaixo ainda evita guardar a chave em claro.
  }
  let hash = 2166136261;
  for (let index = 0; index < raw.length; index += 1) {
    hash ^= raw.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export const AiProviderFormModal: React.FC<AiProviderFormModalProps> = ({
  open,
  initial,
  initialRole = 'backup',
  initialPreset = null,
  presets,
  saveError = null,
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
  const modelListId = useId();
  const modelListVisible = !discovering && allModelOptions.length > 0;

  const loadModels = useCallback(
    async (apiKey: string) => {
      const typedKey = apiKey.trim();
      // Na edição, sem chave digitada, o servidor usa a credencial cifrada salva.
      const providerId = initial && !typedKey ? initial.id : null;
      const effectiveBaseUrl =
        form.kind === 'openai_compatible'
          ? form.baseUrl.trim() || activePreset?.baseUrl || null
          : null;
      if (!hasConnection) {
        setError('Escolha um provedor comum ou informe a URL base da API antes de buscar modelos.');
        return;
      }
      const signature = await discoverySignature({
        kind: form.kind,
        baseUrl: effectiveBaseUrl ?? '',
        preset: form.presetId,
        apiKey: typedKey,
        providerId,
      });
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
          baseUrl: effectiveBaseUrl,
          preset: form.presetId ?? null,
          apiKey: typedKey,
          providerId,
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
      } catch (err) {
        if (seq === discoverySeq.current) {
          setDiscoveredModels([]);
          setError(
            err instanceof Error
              ? err.message
              : 'Não foi possível buscar os modelos. Digite o modelo manualmente.',
          );
        }
      } finally {
        discoveryInFlight.current.delete(signature);
        if (seq === discoverySeq.current) setDiscovering(false);
      }
    },
    [
      form.kind,
      form.baseUrl,
      form.presetId,
      hasConnection,
      presetModelOptions,
      activePreset,
      initial,
      onDiscoverModels,
    ],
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
      applicationsText: prev.applicationsText.trim() || preset.suggestedApplications.join(', '),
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
    onSave(
      {
        displayName: form.displayName.trim(),
        kind: form.kind,
        model: form.model.trim(),
        baseUrl:
          form.kind === 'openai_compatible'
            ? form.baseUrl.trim() || activePreset?.baseUrl || null
            : null,
        preset: form.presetId ?? null,
        applications: parseApplications(form.applicationsText),
        ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
        tier: form.tier,
        priority: form.priority,
        enabled: form.enabled,
        isRouter: form.isRouter,
        timeoutMs: form.timeoutMs,
        maxOutputTokens: form.maxOutputTokens,
      },
      form.role,
    );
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
        applicationsText: initial.applications.join(', '),
        baseUrl: initial.baseUrl || preset?.baseUrl || '',
        apiKey: '',
        tier: initial.tier,
        priority: initial.priority,
        enabled: initial.enabled,
        isRouter: initial.isRouter,
        role: initialRole,
        timeoutMs: initial.timeoutMs,
        maxOutputTokens: initial.maxOutputTokens,
      });
    } else {
      const preset = initialPreset
        ? (presetList.find((item) => item.id === initialPreset) ?? null)
        : null;
      setForm(
        preset
          ? {
              ...EMPTY_FORM,
              role: initialRole,
              displayName: preset.label,
              presetId: preset.id,
              kind: preset.kind,
              baseUrl: preset.baseUrl ?? '',
              model: preset.models[0] ?? '',
              isRouter: preset.router,
              applicationsText: preset.suggestedApplications.join(', '),
            }
          : { ...EMPTY_FORM, role: initialRole },
      );
    }
  }, [open, initial, initialRole, initialPreset, presetList]);

  // Ao fechar, nenhuma assinatura de descoberta (nem o digest da chave) permanece.
  useEffect(() => {
    if (open) return;
    discoveryCache.current.clear();
    discoveryInFlight.current.clear();
    discoverySeq.current += 1;
  }, [open]);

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
        className="max-h-[90vh] w-full max-w-3xl space-y-5 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id={titleId} className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {initial ? 'Editar provedor de IA' : 'Novo provedor de IA'}
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              A chave é gravada cifrada e nunca volta em uma resposta. Deixe em branco para manter a
              atual.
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

        {/* 1. Identidade */}
        <section className={SECTION_CLASS}>
          <h4 className={SECTION_TITLE_CLASS}>1. Identidade</h4>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className={LABEL_CLASS}>Provedor comum (preset)</span>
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
              <span className={HELP_CLASS}>
                O provedor define tipo, URL base e modelos sugeridos.
                {presetList.length === 0 && ' (carregando predefinições…)'}
              </span>
            </label>
            <label className="block space-y-1.5">
              <span className={LABEL_CLASS}>Nome de exibição</span>
              <input
                value={form.displayName}
                onChange={(e) => setForm((prev) => ({ ...prev, displayName: e.target.value }))}
                placeholder="Ex.: Groq — Llama 3.3 gratuito"
                className={INPUT_CLASS}
              />
            </label>
            <div className="space-y-1.5 sm:col-span-2">
              <span className={LABEL_CLASS}>Identificador gerado automaticamente</span>
              <div className={`${INPUT_CLASS} font-mono-num text-slate-500 dark:text-slate-400`}>
                {slug || '—'}
              </div>
              <span className={HELP_CLASS}>
                O slug é definido no servidor e não pode ser editado.
              </span>
            </div>
          </div>
        </section>

        {/* 2. Modelo e atendimento */}
        <section className={SECTION_CLASS}>
          <h4 className={SECTION_TITLE_CLASS}>2. Modelo e atendimento</h4>
          <div className="grid gap-4 sm:grid-cols-2">
            {!activePreset && (
              <label className="block space-y-1.5">
                <span className={LABEL_CLASS}>Tipo de provedor</span>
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
            {activePreset && (
              <div className="space-y-1.5">
                <span className={LABEL_CLASS}>Tipo de provedor</span>
                <div className={INPUT_CLASS}>
                  {activePreset.kind === 'gemini' ? 'Gemini (SDK oficial)' : 'OpenAI compatível'}
                </div>
                <span className={HELP_CLASS}>Definido pelo preset: {activePreset.label}</span>
              </div>
            )}
            <label className="block space-y-1.5">
              <span className={LABEL_CLASS}>Modelo</span>
              <input
                value={form.model}
                onChange={(e) => setForm((prev) => ({ ...prev, model: e.target.value }))}
                role="combobox"
                aria-expanded={modelListVisible}
                aria-controls={modelListVisible ? modelListId : undefined}
                aria-autocomplete="list"
                placeholder="Selecione um modelo descoberto ou digite manualmente"
                className={INPUT_CLASS}
              />
            </label>
            <div className="space-y-2 sm:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <span className={LABEL_CLASS}>Modelos disponíveis</span>
                {modelListVisible && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {allModelOptions.length} opção(ões)
                  </span>
                )}
              </div>
              {discovering && (
                <p
                  className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400"
                  aria-live="polite"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando modelos…
                </p>
              )}
              {error && (
                <p className="text-xs text-red-700 dark:text-red-300">
                  Não foi possível carregar a lista. Você ainda pode digitar o modelo manualmente.
                </p>
              )}
              {modelListVisible && (
                <div
                  id={modelListId}
                  role="listbox"
                  aria-label="Modelos descobertos e sugeridos"
                  className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-1"
                >
                  {allModelOptions.map((model) => (
                    <button
                      key={model}
                      type="button"
                      role="option"
                      aria-selected={form.model === model}
                      onClick={() => setForm((prev) => ({ ...prev, model }))}
                      className={`block w-full cursor-pointer rounded-md px-2 py-1.5 text-left font-mono-num text-xs ${
                        form.model === model
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      {model}
                    </button>
                  ))}
                </div>
              )}
              {!discovering && allModelOptions.length === 0 && !error && (
                <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
                  Nenhum modelo carregado. Use “Buscar modelos” para preencher a lista ou digite o
                  identificador manualmente.
                </p>
              )}
              <span className={HELP_CLASS}>
                {discoveredModels.length > 0
                  ? `${discoveredModels.length} modelo(s) em ${discoverySource || 'esta API'}. Clique em um modelo acima ou digite outro.`
                  : presetModelOptions.length > 0
                    ? 'Modelos sugeridos pelo preset; use “Buscar modelos” para atualizar a lista.'
                    : 'Se a busca falhar, digite o identificador do modelo manualmente.'}
              </span>
            </div>
            <label className="block space-y-1.5">
              <span className={LABEL_CLASS}>Aplicações atendidas</span>
              <input
                value={form.applicationsText}
                onChange={(e) => setForm((prev) => ({ ...prev, applicationsText: e.target.value }))}
                placeholder="questoes, pdf, chat"
                className={`${INPUT_CLASS} font-mono-num`}
              />
              <span className={HELP_CLASS}>
                Lista separada por vírgulas. Vazio = atende qualquer geração do app.
              </span>
            </label>
          </div>
          <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={form.isRouter}
              onChange={(e) => setForm((prev) => ({ ...prev, isRouter: e.target.checked }))}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-blue-600"
            />
            <span>
              Este provedor atende chamadas de roteamento de outros provedores (agregador).
              <span className={HELP_CLASS}>
                Agregadores normalmente oferecem vários modelos em uma única credencial.
              </span>
            </span>
          </label>
        </section>

        {/* 3. Conexão e limites */}
        <section className={SECTION_CLASS}>
          <h4 className={SECTION_TITLE_CLASS}>3. Conexão e limites</h4>
          {form.kind === 'openai_compatible' && (
            <label className="block space-y-1.5">
              <span className={LABEL_CLASS}>URL base da API</span>
              <input
                type="text"
                value={form.baseUrl}
                onChange={(e) => setForm((prev) => ({ ...prev, baseUrl: e.target.value }))}
                onBlur={() => void loadModels(form.apiKey)}
                placeholder="https://openrouter.ai/api/v1"
                className={`${INPUT_CLASS} font-mono-num`}
              />
              <span className={HELP_CLASS}>
                {activePreset
                  ? `Preenchida pelo preset ${activePreset.label}; você pode ajustar a URL antes de salvar. `
                  : ''}
                HTTPS público em caminho de API seguro, Ollama local ou loopback com caminho seguro.
                O servidor revalida a origem antes de salvar e antes de cada chamada.
              </span>
            </label>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className={LABEL_CLASS}>Timeout (ms)</span>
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
              <span className={LABEL_CLASS}>Máximo de tokens de saída</span>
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
        </section>

        {/* 4. Credencial */}
        <section className={SECTION_CLASS}>
          <h4 className={SECTION_TITLE_CLASS}>4. Credencial</h4>
          <label className="block space-y-1.5">
            <span className={LABEL_CLASS}>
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
            <span className={HELP_CLASS}>
              {initial
                ? 'Com o campo vazio, “Buscar modelos” usa a chave cifrada salva e a URL já gravada. Para testar outra chave ou URL, salve a alteração antes.'
                : 'A chave digitada é usada na busca e gravada cifrada quando você salva o provedor.'}
            </span>
            {initial?.configured && (
              <span className="block text-[11px] text-emerald-700 dark:text-emerald-400">
                Chave salva{capturedHint(initial)}. Ela não é exibida nem devolvida pela API.
              </span>
            )}
            {initial?.secretRef && (
              <span className={HELP_CLASS}>
                Variável legada associada: {initial.secretRef}. Ela não é usada como fallback na
                descoberta; use “Chaves e credenciais” para copiar o nome ou remover a chave
                cifrada.
              </span>
            )}
          </label>
        </section>

        {/* 5. Papel na fila */}
        <section className={SECTION_CLASS}>
          <h4 className={SECTION_TITLE_CLASS}>5. Papel na fila</h4>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className={LABEL_CLASS}>Papel</span>
              <select
                value={form.role}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, role: e.target.value as AiProviderQueueRole }))
                }
                className={INPUT_CLASS}
              >
                <option value="backup">Modelo de backup</option>
                <option value="principal">Modelo principal</option>
              </select>
              <span className={HELP_CLASS}>
                “Principal” move o provedor para o início do próprio tier; a preferência por
                gratuitos continua valendo.
              </span>
            </label>
            <label className="block space-y-1.5">
              <span className={LABEL_CLASS}>Categoria</span>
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
              <span className={LABEL_CLASS}>Prioridade dentro da categoria</span>
              <input
                type="number"
                min={0}
                max={9999}
                value={form.priority}
                onChange={(e) => setForm((prev) => ({ ...prev, priority: Number(e.target.value) }))}
                className={INPUT_CLASS}
              />
              <span className={HELP_CLASS}>
                A ordem exibida na área de IA é a ordem efetiva; editar a posição na lista é mais
                simples que alterar este número.
              </span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 self-end pb-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm((prev) => ({ ...prev, enabled: e.target.checked }))}
                className="h-4 w-4 rounded border-slate-300 accent-blue-600"
              />
              Habilitado no roteador
            </label>
          </div>
        </section>

        {(error || saveError) && (
          <p
            role="alert"
            className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-sm text-red-700 dark:text-red-300"
          >
            {error || saveError}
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

function capturedHint(provider: AiProviderItem): string {
  return provider.keyHint ? ` · termina em ${provider.keyHint}` : '';
}
