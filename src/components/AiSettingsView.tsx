import { AlertTriangle, CheckCircle2, Settings2 } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import {
  isProviderEligible,
  moveProviderWithinTier,
  promoteProviderWithinTier,
  sortProvidersForRouter,
} from '../lib/ai-provider-ordering';
import { getRepositories } from '../repositories';
import type { AiProviderItem, AiProviderMutation, AiProviderPresets, UserProfile } from '../types';
import { AiCredentialsTable } from './AiCredentialsTable';
import { AiProviderCard } from './AiProviderCard';
import { AiProviderFormModal, type AiProviderQueueRole } from './AiProviderFormModal';
import { AiProviderList, type BackupEntry } from './AiProviderList';
import { ConfirmDialog } from './ConfirmDialog';

interface AiSettingsViewProps {
  user: UserProfile;
}

interface ModalState {
  open: boolean;
  initial: AiProviderItem | null;
  role: AiProviderQueueRole;
  /** Preset autoconfigurável escolhido na lista de provedores prontos. */
  presetId: string | null;
}

interface PendingSave {
  payload: AiProviderMutation;
  role: AiProviderQueueRole;
  initial: AiProviderItem | null;
}

interface Feedback {
  kind: 'ok' | 'warn' | 'error';
  text: string;
}

type ConfirmAction = 'delete' | 'clear-key' | 'principal' | null;

function sameOrder(left: AiProviderItem[], right: AiProviderItem[]): boolean {
  return (
    left.map((provider) => provider.id).join('|') === right.map((provider) => provider.id).join('|')
  );
}

function copyToClipboard(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(value);
  // Fallback para contextos sem Clipboard API (HTTP local): apenas texto, nunca segredo.
  const area = document.createElement('textarea');
  area.value = value;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  document.body.removeChild(area);
  return Promise.resolve();
}

export const AiSettingsView: React.FC<AiSettingsViewProps> = ({ user }) => {
  const repos = getRepositories();
  const isAdmin = user.role === 'admin';

  const [providers, setProviders] = useState<AiProviderItem[]>([]);
  const [presets, setPresets] = useState<AiProviderPresets | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState>({
    open: false,
    initial: null,
    role: 'backup',
    presetId: null,
  });
  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [confirmTarget, setConfirmTarget] = useState<AiProviderItem | null>(null);
  const [principalPickerOpen, setPrincipalPickerOpen] = useState(false);
  const [principalCandidate, setPrincipalCandidate] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const pickerRef = useDialogA11y<HTMLDivElement>(principalPickerOpen, () =>
    setPrincipalPickerOpen(false),
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, presetList] = await Promise.all([
        repos.aiProviders.list(),
        repos.aiProviders.presets(),
      ]);
      setProviders(list);
      setPresets(presetList);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível carregar os provedores de IA.',
      );
    } finally {
      setLoading(false);
    }
  }, [repos]);

  useEffect(() => {
    if (!isAdmin) return;
    void load();
  }, [isAdmin, load]);

  // Ordem idêntica à do roteador (tier → prioridade → slug), inclusive para
  // provedores desativados: a UI nunca inventa uma ordem "bonita" diferente.
  const ordered = useMemo(() => sortProvidersForRouter(providers), [providers]);
  const eligible = useMemo(() => ordered.filter(isProviderEligible), [ordered]);
  const principal = eligible[0] ?? null;
  const backups = useMemo<BackupEntry[]>(() => {
    const positions = new Map(eligible.slice(1).map((provider, index) => [provider.id, index + 1]));
    return ordered
      .filter((provider) => provider.id !== principal?.id)
      .map((provider) => ({ provider, position: positions.get(provider.id) ?? null }));
  }, [ordered, eligible, principal]);

  // Todos os presets são autoconfiguráveis: URL base e modelos já vêm do servidor.
  const readyPresets = useMemo(() => presets?.presets ?? [], [presets]);

  const commitSave = async (
    payload: AiProviderMutation,
    role: AiProviderQueueRole,
    initial: AiProviderItem | null,
  ) => {
    setBusy(true);
    setFeedback(null);
    setModalError(null);
    try {
      const saved = initial
        ? await repos.aiProviders.update(initial.id, payload)
        : await repos.aiProviders.create(payload);

      const base = initial
        ? providers.map((provider) => (provider.id === saved.id ? saved : provider))
        : [...providers, saved];

      if (role === 'principal') {
        const next = promoteProviderWithinTier(base, saved.id, saved.tier);
        if (next && !sameOrder(next, base)) {
          await repos.aiProviders.reorder(next.map((provider) => provider.id));
        }
        const crossesTiers = Boolean(principal && principal.tier !== saved.tier);
        setFeedback({
          kind: crossesTiers ? 'warn' : 'ok',
          text: crossesTiers
            ? `"${saved.displayName}" virou o primeiro da categoria ${saved.tier === 'free' ? 'gratuita' : 'paga'}. Provedores gratuitos continuam sendo tentados antes dos pagos.`
            : `"${saved.displayName}" agora é o modelo principal.`,
        });
      } else {
        setFeedback({ kind: 'ok', text: `Provedor "${saved.displayName}" salvo.` });
      }
      await load();
      // Só desmonta o formulário (e a confirmação) depois que tudo deu certo.
      setModal({ open: false, initial: null, role: 'backup', presetId: null });
      setPendingSave(null);
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Erro ao salvar o provedor de IA.';
      setFeedback({ kind: 'error', text });
      // O formulário fica montado até o sucesso; a causa aparece dentro dele.
      // Fechar a confirmação aqui evita que o overlay cubra o erro e prende o fluxo.
      setModalError(text);
      setPendingSave(null);
    } finally {
      setBusy(false);
    }
  };

  const handleSave = (payload: AiProviderMutation, role: AiProviderQueueRole) => {
    const initial = modal.initial;
    if (role === 'principal' && principal?.id !== initial?.id) {
      setPendingSave({ payload, role, initial });
      // Não desmontar o formulário aqui: se o save falhar, o erro precisa de um
      // container visível quando a confirmação for fechada no catch.
      return;
    }
    void commitSave(payload, role, initial);
  };

  const handleDiscoverModels = (input: {
    kind: AiProviderItem['kind'];
    baseUrl?: string | null;
    preset?: string | null;
    apiKey: string;
    providerId?: string | null;
  }) => repos.aiProviders.discoverModels(input);

  const openCreate = (role: AiProviderQueueRole) => {
    setFeedback(null);
    setModalError(null);
    setModal({ open: true, initial: null, role, presetId: null });
  };

  const openCreateFromPreset = (presetId: string) => {
    setFeedback(null);
    setModalError(null);
    setModal({ open: true, initial: null, role: 'backup', presetId });
  };

  const openEdit = (provider: AiProviderItem) => {
    setFeedback(null);
    setModalError(null);
    const role: AiProviderQueueRole = principal?.id === provider.id ? 'principal' : 'backup';
    setModal({ open: true, initial: provider, role, presetId: null });
  };

  const handleMove = async (id: string, direction: -1 | 1) => {
    const next = moveProviderWithinTier(providers, id, direction);
    if (!next) {
      setFeedback({
        kind: 'warn',
        text: 'Não é possível reordenar através de categorias diferentes.',
      });
      return;
    }
    if (!sameOrder(next, ordered)) {
      const principalIndex = ordered.findIndex((provider) => provider.id === principal?.id);
      const nextPrincipalIndex = next.findIndex((provider) => provider.id === principal?.id);
      if (principalIndex !== nextPrincipalIndex) {
        setFeedback({
          kind: 'warn',
          text: 'Para trocar o principal, use “Tornar principal” ou “Trocar principal”.',
        });
        return;
      }
    }
    setBusy(true);
    setFeedback(null);
    try {
      await repos.aiProviders.reorder(next.map((provider) => provider.id));
      setFeedback({ kind: 'ok', text: 'Ordem de fallback atualizada.' });
      await load();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Erro ao reordenar provedores.',
      });
    } finally {
      setBusy(false);
    }
  };

  const promote = async (provider: AiProviderItem) => {
    const next = promoteProviderWithinTier(providers, provider.id, provider.tier);
    setConfirmAction(null);
    setConfirmTarget(null);
    setPrincipalPickerOpen(false);
    if (!next) return;

    setBusy(true);
    setFeedback(null);
    try {
      if (!sameOrder(next, ordered)) {
        await repos.aiProviders.reorder(next.map((item) => item.id));
      }
      const crossesTiers = Boolean(principal && principal.tier !== provider.tier);
      setFeedback({
        kind: crossesTiers ? 'warn' : 'ok',
        text: crossesTiers
          ? `"${provider.displayName}" virou o primeiro da categoria ${provider.tier === 'free' ? 'gratuita' : 'paga'}. Provedores gratuitos continuam na frente.`
          : `"${provider.displayName}" agora é o modelo principal.`,
      });
      await load();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Erro ao definir o modelo principal.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async (provider: AiProviderItem) => {
    setTestingId(provider.id);
    setFeedback(null);
    try {
      const result = await repos.aiProviders.test(provider.id);
      setFeedback(
        result.ok
          ? {
              kind: 'ok',
              text: `Conexão OK com ${result.provider}: ${result.model} respondeu em ${result.latencyMs} ms.`,
            }
          : {
              kind: 'error',
              text: `${provider.displayName}: ${result.error || 'falha no teste de conexão.'}`,
            },
      );
      await load();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Erro ao testar a conexão.',
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleToggleEnabled = async (provider: AiProviderItem) => {
    setBusy(true);
    setFeedback(null);
    try {
      await repos.aiProviders.update(provider.id, { enabled: !provider.enabled });
      setFeedback({
        kind: 'ok',
        text: `Provedor "${provider.displayName}" ${provider.enabled ? 'desativado' : 'ativado'}.`,
      });
      await load();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Erro ao alterar o provedor.',
      });
    } finally {
      setBusy(false);
    }
  };

  const runConfirm = async () => {
    const target = confirmTarget;
    if (!target) {
      setConfirmAction(null);
      return;
    }
    if (confirmAction === 'principal') {
      await promote(target);
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      if (confirmAction === 'delete') {
        await repos.aiProviders.delete(target.id);
        setFeedback({ kind: 'ok', text: `Provedor "${target.displayName}" removido.` });
      } else if (confirmAction === 'clear-key') {
        await repos.aiProviders.update(target.id, { apiKey: null });
        setFeedback({
          kind: 'ok',
          text: target.secretRef
            ? `Chave removida. "${target.displayName}" agora usa a variável ${target.secretRef}, se ela estiver definida no servidor.`
            : `Chave removida de "${target.displayName}". O provedor ficou sem credencial.`,
        });
      }
      setConfirmAction(null);
      setConfirmTarget(null);
      await load();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Erro ao concluir a operação.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCopySecretRef = async (name: string) => {
    if (!name) return;
    try {
      await copyToClipboard(name);
      setFeedback({
        kind: 'ok',
        text: `Nome da variável "${name}" copiado. Nenhuma chave foi copiada.`,
      });
    } catch {
      setFeedback({
        kind: 'error',
        text: 'Não foi possível copiar o nome da variável. Verifique a permissão da área de transferência.',
      });
    }
  };

  const askConfirmation = (action: Exclude<ConfirmAction, null>, provider: AiProviderItem) => {
    setFeedback(null);
    setConfirmAction(action);
    setConfirmTarget(provider);
  };

  const openPrincipalPicker = () => {
    setFeedback(null);
    setPrincipalCandidate(eligible[1]?.id ?? eligible[0]?.id ?? '');
    setPrincipalPickerOpen(true);
  };

  if (!isAdmin) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Configurações de IA
        </h1>
        <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-6 text-sm text-amber-800 dark:text-amber-200">
          Esta área é restrita a administradores.
        </div>
      </div>
    );
  }

  const confirmTitle =
    confirmAction === 'delete'
      ? 'Excluir provedor de IA?'
      : confirmAction === 'clear-key'
        ? 'Remover a chave cifrada?'
        : 'Tornar este provedor o principal?';
  const confirmDescription =
    confirmAction === 'delete'
      ? `Remover "${confirmTarget?.displayName || ''}" da fila? A chave cifrada também será excluída.`
      : confirmAction === 'clear-key'
        ? `A chave cifrada de "${confirmTarget?.displayName || ''}" será apagada. ${
            confirmTarget?.secretRef
              ? `O provedor passa a depender da variável ${confirmTarget.secretRef}, se definida no servidor.`
              : 'Sem outra credencial, o provedor sairá da fila de fallback.'
          }`
        : `O provedor será movido para o início da sua categoria. Gratuitos continuam sendo tentados antes dos pagos (regra de custo preservada).`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Settings2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Configurações de IA
            </h1>
          </div>
          <p className="mt-1 max-w-3xl text-sm text-slate-600 dark:text-slate-400">
            Modelo principal, backups e credenciais. A ordem exibida é a ordem efetiva usada pelo
            roteador: gratuitos primeiro, depois prioridade e slug.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openCreate('backup')}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer self-start"
        >
          Novo provedor
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm ${
            feedback.kind === 'ok'
              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
              : feedback.kind === 'warn'
                ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
          }`}
        >
          {feedback.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {!loading && readyPresets.length > 0 && (
        <section
          aria-labelledby="ready-presets-title"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
        >
          <div className="mb-3">
            <h2
              id="ready-presets-title"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Provedores prontos
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Configuração automática: escolha um provedor conhecido e cole só a chave (ou nenhuma,
              nos provedores locais).
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {readyPresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={busy}
                onClick={() => openCreateFromPreset(preset.id)}
                className="flex flex-col items-start gap-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-left hover:border-blue-400 dark:hover:border-blue-500 disabled:opacity-50 cursor-pointer"
              >
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {preset.label}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {preset.requiresApiKey ? 'Colar chave de API' : 'Sem chave'}
                  {preset.router ? ' · agregador' : ''}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <AiProviderCard
        provider={principal}
        loading={loading}
        error={error}
        busy={busy}
        testingId={testingId}
        onRetry={() => void load()}
        onAdd={() => openCreate('principal')}
        onEdit={openEdit}
        onChoosePrincipal={openPrincipalPicker}
        onTest={(provider) => void handleTest(provider)}
        onReplaceKey={(provider) => openEdit(provider)}
        onRemoveKey={(provider) => askConfirmation('clear-key', provider)}
        onCopySecretRef={(name) => void handleCopySecretRef(name)}
        onToggleEnabled={(provider) => void handleToggleEnabled(provider)}
      />

      <AiProviderList
        entries={backups}
        loading={loading}
        error={error}
        busy={busy}
        testingId={testingId}
        onRetry={() => void load()}
        onAdd={() => openCreate('backup')}
        onMove={(id, direction) => void handleMove(id, direction)}
        onEdit={openEdit}
        onMakePrincipal={(provider) => askConfirmation('principal', provider)}
        onTest={(provider) => void handleTest(provider)}
        onToggleEnabled={(provider) => void handleToggleEnabled(provider)}
        onDelete={(provider) => askConfirmation('delete', provider)}
      />

      <AiCredentialsTable
        providers={ordered}
        loading={loading}
        error={error}
        busy={busy}
        testingId={testingId}
        onRetry={() => void load()}
        onReplaceKey={(provider) => openEdit(provider)}
        onTest={(provider) => void handleTest(provider)}
        onCopySecretRef={(name) => void handleCopySecretRef(name)}
      />

      <AiProviderFormModal
        open={modal.open}
        initial={modal.initial}
        initialRole={modal.role}
        initialPreset={modal.presetId}
        presets={presets}
        saveError={modalError}
        busy={busy}
        onSave={handleSave}
        onDiscoverModels={handleDiscoverModels}
        onClose={() => {
          setModal({ open: false, initial: null, role: 'backup', presetId: null });
          setModalError(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingSave)}
        title="Definir como modelo principal?"
        description="O provedor será movido para o início da sua categoria. Gratuitos continuam sendo tentados antes dos pagos."
        confirmLabel="Tornar principal"
        isBusy={busy}
        onConfirm={() => {
          const pending = pendingSave;
          if (pending) void commitSave(pending.payload, pending.role, pending.initial);
        }}
        onCancel={() => {
          setPendingSave(null);
          setModalError(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmAction) && !pendingSave}
        title={confirmTitle}
        description={confirmDescription}
        confirmLabel={
          confirmAction === 'delete'
            ? 'Excluir provedor'
            : confirmAction === 'clear-key'
              ? 'Remover chave'
              : 'Tornar principal'
        }
        isBusy={busy}
        onConfirm={() => void runConfirm()}
        onCancel={() => {
          setConfirmAction(null);
          setConfirmTarget(null);
        }}
      />

      {principalPickerOpen && (
        <div
          ref={pickerRef}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-principal-picker-title"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div>
              <h3
                id="ai-principal-picker-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Trocar modelo principal
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                O escolhido passa a ser o primeiro da sua categoria. A preferência por gratuitos é
                mantida.
              </p>
            </div>
            {eligible.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Nenhum provedor elegível (habilitado e com credencial). Configure um antes de
                trocar.
              </p>
            ) : (
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Provedor
                </span>
                <select
                  value={principalCandidate}
                  onChange={(event) => setPrincipalCandidate(event.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  {eligible.map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {provider.displayName} · {provider.model} (
                      {provider.tier === 'free' ? 'gratuito' : 'pago'})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
              <button
                type="button"
                onClick={() => setPrincipalPickerOpen(false)}
                className="cursor-pointer rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!principalCandidate || eligible.length === 0 || busy}
                onClick={() => {
                  const target = providers.find((provider) => provider.id === principalCandidate);
                  if (target) askConfirmation('principal', target);
                  setPrincipalPickerOpen(false);
                }}
                className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                Continuar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
