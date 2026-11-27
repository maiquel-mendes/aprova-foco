import { Loader2, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type {
  AiProviderBaseUrlPreset,
  AiProviderItem,
  AiProviderKind,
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
  onClose: () => void;
}

const EMPTY_FORM: AiProviderMutation = {
  slug: '',
  displayName: '',
  kind: 'gemini',
  model: 'gemini-4-hydrogen',
  baseUrl: null,
  secretRef: 'GEMINI_API_KEY',
  tier: 'free',
  priority: 0,
  enabled: true,
  isRouter: false,
  timeoutMs: 20000,
  maxOutputTokens: 16384,
};

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100';

export const AiProviderFormModal: React.FC<AiProviderFormModalProps> = ({
  open,
  initial,
  presets,
  busy = false,
  onSave,
  onClose,
}) => {
  const [form, setForm] = useState<AiProviderMutation>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(
      initial
        ? {
            slug: initial.slug,
            displayName: initial.displayName,
            kind: initial.kind,
            model: initial.model,
            baseUrl: initial.baseUrl,
            secretRef: initial.secretRef,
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

  if (!open) return null;

  const baseUrlOptions: AiProviderBaseUrlPreset[] = (presets?.baseUrls || []).filter(
    (preset) => preset.kind === form.kind,
  );
  const modelSuggestions = presets?.models[form.kind] || [];

  const update = <K extends keyof AiProviderMutation>(key: K, value: AiProviderMutation[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleKindChange = (kind: AiProviderKind) => {
    const firstPreset = (presets?.baseUrls || []).find((preset) => preset.kind === kind);
    setForm((prev) => ({
      ...prev,
      kind,
      baseUrl: firstPreset ? firstPreset.value : null,
      model: presets?.models[kind]?.[0] || prev.model,
      isRouter: firstPreset ? firstPreset.router : false,
      secretRef: kind === 'gemini' ? 'GEMINI_API_KEY' : prev.secretRef,
    }));
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (form.displayName.trim().length < 2 || form.model.trim().length < 2) {
      setError('Informe nome de exibição e modelo.');
      return;
    }
    if (form.kind === 'openai_compatible' && !form.baseUrl) {
      setError('Selecione uma URL base autorizada.');
      return;
    }
    setError(null);
    onSave({ ...form, displayName: form.displayName.trim(), model: form.model.trim() });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={initial ? 'Editar provedor de IA' : 'Novo provedor de IA'}
    >
      <form
        onSubmit={handleSubmit}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {initial ? 'Editar provedor de IA' : 'Novo provedor de IA'}
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              A chave nunca é enviada pelo navegador: informe apenas o nome da variável de ambiente.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Fechar formulário"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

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
          <label className="block space-y-1.5">
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Identificador (slug)
            </span>
            <input
              value={form.slug}
              onChange={(e) => update('slug', e.target.value.toLowerCase())}
              disabled={Boolean(initial)}
              placeholder="groq-llama-gratuito"
              className={`${INPUT_CLASS} disabled:opacity-60`}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Tipo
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
          <label className="block space-y-1.5">
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Modelo
            </span>
            <input
              value={form.model}
              onChange={(e) => update('model', e.target.value)}
              list="ai-provider-model-options"
              className={INPUT_CLASS}
            />
            <datalist id="ai-provider-model-options">
              {modelSuggestions.map((model) => (
                <option key={model} value={model} />
              ))}
            </datalist>
          </label>

          {form.kind === 'openai_compatible' && (
            <label className="block space-y-1.5 sm:col-span-2">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                URL base autorizada
              </span>
              <select
                value={form.baseUrl || ''}
                onChange={(e) => {
                  const preset = baseUrlOptions.find((option) => option.value === e.target.value);
                  setForm((prev) => ({
                    ...prev,
                    baseUrl: e.target.value,
                    isRouter: preset?.router || false,
                  }));
                }}
                className={INPUT_CLASS}
              >
                <option value="">Selecione...</option>
                {baseUrlOptions.map((preset) => (
                  <option key={preset.value} value={preset.value}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block space-y-1.5 sm:col-span-2">
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Variável de ambiente da chave
            </span>
            <input
              value={form.secretRef}
              onChange={(e) => update('secretRef', e.target.value.toUpperCase())}
              placeholder="AI_PROVIDER_OPENROUTER_API_KEY"
              className={`${INPUT_CLASS} font-mono-num`}
            />
            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
              Use GEMINI_API_KEY ou AI_PROVIDER_&lt;NOME&gt;_API_KEY. Defina no servidor e reinicie.
            </span>
          </label>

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
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => update('enabled', e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-blue-600"
            />
            Habilitado no roteador
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isRouter}
              onChange={(e) => update('isRouter', e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-blue-600"
            />
            É agregador (roteia vários modelos)
          </label>
        </div>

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
            className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {busy ? 'Salvando...' : initial ? 'Salvar alterações' : 'Adicionar provedor'}
          </button>
        </div>
      </form>
    </div>
  );
};
