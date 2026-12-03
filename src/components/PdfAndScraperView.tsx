import {
  Bot,
  CheckCircle2,
  FileCheck2,
  FileUp,
  Globe,
  Link2,
  Loader2,
  type LucideIcon,
  Pencil,
  Plus,
  PlusCircle,
  ScrollText,
  ShieldCheck,
  Trash2,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import { getRepositories } from '../repositories';
import type { QuestionMutationPayload } from '../repositories/contracts';
import type {
  AdminUserItem,
  DetectedPdfMetadata,
  PdfImportHistory,
  QuestionItem,
  ScrapeJobHistory,
  ScrapeSourcePreset,
  UserProfile,
  UserRole,
} from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { type QuestionFormInitial, QuestionFormModal } from './QuestionFormModal';
import { QuestionReviewPanel } from './QuestionReviewPanel';

interface ExtractedDraft {
  subject: string;
  topic: string;
  organ: string;
  difficulty: string;
  questionType: string;
  statement: string;
  options: { key: string; text: string }[];
  correctOption: string;
  commentary: string;
  sourceNumber?: string;
  answerKeyApplied?: boolean | undefined;
  answerKeyLookup?: boolean;
  aiSuggestion?: string;
}

interface PdfExtractResponse {
  fileName: string;
  title: string;
  board: string;
  career: string;
  year: number;
  questions: ExtractedDraft[];
  extracted?: ExtractedDraft[];
  detected?: DetectedPdfMetadata;
  answerKeySource?: 'provided' | 'lookup' | 'inferred';
  answerKeyLookupUrl?: string | null;
  annulledCount?: number;
  chunksProcessed?: number;
  duplicateCount?: number;
  textLayerUsed?: boolean;
}

/** Resposta de `/api/pdfs/inspect-url`: o que o link contém, antes de extrair. */
interface UrlInspection {
  finalUrl: string;
  sizeBytes: number;
  contentType: string | null;
  pages: number;
  classification: {
    isExam: boolean;
    confidence: number;
    format: 'multiple_choice' | 'true_false' | 'unknown';
    questionCount: number;
    reason: string;
  };
}

interface ScrapeMetrics {
  found: number;
  duplicatesDiscarded: number;
  failed: number;
  retries: number;
  durationMs: number;
  partial: boolean;
  circuitBreaks?: number;
  partialReason?: 'none' | 'quarantine' | 'configuration' | 'transient';
}

const MAX_DRAFTS = 200;
const PDF_BOARDS = ['FGV', 'Cebraspe', 'FCC', 'Vunesp', 'Cesgranrio', 'IBFC', 'IDECAN'];
const PDF_CAREERS = ['Tribunais', 'Fiscal', 'Administrativo', 'Policial', 'Bancos', 'TI'];
const PDF_SUBJECTS = [
  'Direito Constitucional',
  'Direito Administrativo',
  'Língua Portuguesa',
  'Raciocínio Lógico',
  'Direito Tributário',
  'Direito Penal',
  'Processo Penal',
  'Conhecimentos Bancários',
  'Informática e TI',
  'Contabilidade Pública',
];

type EditorialMode = 'pdf' | 'scraper' | 'review' | 'users';

interface EditorialNavItem {
  key: EditorialMode;
  shortLabel: string;
  label: string;
  description: string;
  icon: LucideIcon;
  adminOnly?: boolean;
}

const EDITORIAL_NAV_GROUPS: {
  title: string;
  adminOnly?: boolean;
  items: EditorialNavItem[];
}[] = [
  {
    title: 'Coleta',
    items: [
      {
        key: 'pdf',
        shortLabel: 'PDFs',
        label: 'Envio de PDFs',
        description: 'Provas, gabaritos e prévia editável',
        icon: FileUp,
      },
      {
        key: 'scraper',
        shortLabel: 'Portais',
        label: 'Portais Oficiais',
        description: 'Coleta assistida em sites oficiais',
        icon: Globe,
        adminOnly: true,
      },
      {
        key: 'review',
        shortLabel: 'Curadoria',
        label: 'Fila de Curadoria',
        description: 'Aprovação de respostas e questões',
        icon: ScrollText,
      },
    ],
  },
  {
    title: 'Administração',
    adminOnly: true,
    items: [
      {
        key: 'users',
        shortLabel: 'Usuários',
        label: 'Usuários e Permissões',
        description: 'Papéis, acessos e convites',
        icon: Users,
      },
    ],
  },
];

const EDITORIAL_HEADINGS: Record<EditorialMode, { title: string; subtitle: string }> = {
  pdf: {
    title: 'Envio e Gestão de PDFs',
    subtitle:
      'Envie cadernos e gabaritos, acompanhe a extração e revise as questões antes de gravar.',
  },
  scraper: {
    title: 'Coleta em Portais Oficiais',
    subtitle: 'Selecione um portal, acompanhe o histórico e revise o material coletado pela IA.',
  },
  review: {
    title: 'Fila de Curadoria',
    subtitle: 'Confira alternativas, aprove respostas e questões antes de publicar.',
  },
  users: {
    title: 'Usuários e Permissões',
    subtitle: 'Veja contas, altere papéis e mantenha o acesso editorial sob controle.',
  },
};

function draftFingerprint(statement: string): string {
  return statement
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 300);
}

function draftToFormInitial(
  draft: ExtractedDraft,
  board: string,
  career: string,
  year: number,
): QuestionFormInitial {
  return {
    board,
    career,
    year,
    subject: draft.subject,
    topic: draft.topic,
    organ: draft.organ,
    difficulty: draft.difficulty,
    questionType: draft.questionType === 'true_false' ? 'true_false' : 'multiple_choice',
    statement: draft.statement,
    optionsJson: draft.options.map((option) => ({ ...option })),
    correctOption: draft.correctOption,
    commentary: draft.commentary,
  };
}

interface PdfAndScraperViewProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onQuestionsAdded: () => void;
  /** Atalho para a área dedicada "Configurações > IA" (somente admin). */
  onOpenAiSettings: () => void;
}

export const PdfAndScraperView: React.FC<PdfAndScraperViewProps> = ({
  user,
  onUserUpdated,
  onQuestionsAdded,
  onOpenAiSettings,
}) => {
  const repos = getRepositories();
  const userRole = user.role;
  const currentUserId = user.uid;
  const isAdmin = userRole === 'admin';
  const [mode, setMode] = useState<EditorialMode>('pdf');

  // PDF Import states
  /**
   * Fila de provas: cada item carrega a própria origem e o próprio gabarito.
   * O gabarito é opcional e nunca é compartilhado entre provas diferentes.
   */
  interface PdfQueueEntry {
    id: string;
    file: File | null;
    url: string;
    answerKeyMode: 'none' | 'file' | 'url' | 'text';
    answerKeyFile: File | null;
    answerKeyUrl: string;
    answerKeyText: string;
  }
  const [pdfQueue, setPdfQueue] = useState<PdfQueueEntry[]>([]);
  const [title, setTitle] = useState('');
  const [board, setBoard] = useState('FGV');
  const [career, setCareer] = useState('Tribunais');
  const [year, setYear] = useState(2025);
  const [subject, setSubject] = useState('Direito Constitucional');
  const [topic, setTopic] = useState('');
  const [manualMeta, setManualMeta] = useState<Record<string, boolean>>({});
  const [materialOrigin, setMaterialOrigin] = useState<'official_exam' | 'doctrine'>(
    'official_exam',
  );
  /** Link ainda não adicionado à fila. */
  const [pdfUrl, setPdfUrl] = useState('');
  const [urlInspect, setUrlInspect] = useState<UrlInspection | null>(null);
  const [inspectingUrl, setInspectingUrl] = useState(false);
  const [answerKeySource, setAnswerKeySource] = useState<'provided' | 'lookup' | 'inferred' | null>(
    null,
  );
  const [extractProgress, setExtractProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [drafts, setDrafts] = useState<ExtractedDraft[]>([]);
  const [pdfHistory, setPdfHistory] = useState<PdfImportHistory[]>([]);
  const [editingDraftIndex, setEditingDraftIndex] = useState<number | null>(null);

  // Official Scraper states
  const [sources, setSources] = useState<ScrapeSourcePreset[]>([]);
  const [scrapeHistory, setScrapeHistory] = useState<ScrapeJobHistory[]>([]);
  const [customSourceName, setCustomSourceName] = useState('Portal Cebraspe Oficial');
  const [customSourceUrl, setCustomSourceUrl] = useState('https://www.cebraspe.org.br/concursos');
  const [customBoard, setCustomBoard] = useState('Cebraspe');
  const [customCareer, setCustomCareer] = useState('Tribunais');
  const [scrapeQuantity, setScrapeQuantity] = useState<number>(4);
  const [runningScrapeId, setRunningScrapeId] = useState<string | null>(null);
  const [scrapedPreview, setScrapedPreview] = useState<QuestionItem[]>([]);
  // Cadastro de fonte oficial
  const [newSourceOpen, setNewSourceOpen] = useState(false);
  const [newSourceName, setNewSourceName] = useState('');
  const [newSourceUrl, setNewSourceUrl] = useState('');
  const [newSourceBoard, setNewSourceBoard] = useState('Cebraspe');
  const [newSourceCareer, setNewSourceCareer] = useState('Tribunais');
  const [newSourceDesc, setNewSourceDesc] = useState('');
  const [newSourceError, setNewSourceError] = useState<string | null>(null);
  // Busca de fontes via IA
  const [aiSourceSearch, setAiSourceSearch] = useState('');
  const [aiSourcesSuggested, setAiSourcesSuggested] = useState<
    Array<{ name: string; url: string; board: string; career: string; reason: string }>
  >([]);
  const [aiSourcesLoading, setAiSourcesLoading] = useState(false);
  const [aiSourcesError, setAiSourcesError] = useState<string | null>(null);
  const [scrapeLog, setScrapeLog] = useState<
    Array<{
      sourceName: string;
      found: number;
      inserted: number;
      status: 'ok' | 'error';
      error?: string | undefined;
      duplicatesDiscarded?: number | undefined;
      failed?: number | undefined;
      retries?: number | undefined;
      durationMs?: number | undefined;
      partial?: boolean | undefined;
      circuitBreaks?: number | undefined;
      partialReason?: 'none' | 'quarantine' | 'configuration' | 'transient' | undefined;
    }>
  >([]);
  const [scrapeHistoryPage, setScrapeHistoryPage] = useState(0);
  const SCRAPE_HISTORY_PAGE_SIZE = 10;

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // PDF deletion + Manual Question modal
  const [pdfDeleteTarget, setPdfDeleteTarget] = useState<PdfImportHistory | null>(null);
  const [deletingPdf, setDeletingPdf] = useState(false);
  const [manualModalOpen, setManualModalOpen] = useState(false);

  // Admin User Management states
  const [adminUsers, setAdminUsers] = useState<AdminUserItem[]>([]);
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);

  // Trava por ação: evita que um segundo clique dispare outra requisição cara
  // antes do React atualizar o estado de "busy".
  const actionLocks = useRef(new Set<string>());
  // Cancelamento propagado até o provedor de IA (Fase C3).
  const extractAbortRef = useRef<AbortController | null>(null);
  const scrapeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isAdmin && mode !== 'pdf') {
      setMode('pdf');
    }
  }, [isAdmin, mode]);

  const loadMetadata = useCallback(async () => {
    try {
      const pdfs = await repos.pdfImports.listImports(user.uid, user.email);
      setPdfHistory(pdfs);

      if (isAdmin) {
        const [srcRes, jobs, usersList] = await Promise.all([
          repos.scraper.listSources(),
          repos.scraper.listHistory(user.uid, user.email),
          repos.users.listAdminUsers(user.uid, user.email),
        ]);
        setSources(srcRes);
        setScrapeHistory(jobs);
        setAdminUsers(usersList);
      }
    } catch {
      // Ignore secondary metadata error on initial load
    }
  }, [isAdmin, repos, user.uid, user.email]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  const markManual = (field: string) => {
    setManualMeta((prev) => ({ ...prev, [field]: true }));
  };

  const applyDetectedMetadata = (detected?: DetectedPdfMetadata) => {
    if (!detected) return;
    const d = detected as {
      title: string;
      board: string;
      career: string;
      subject: string;
      topic: string;
      year: string;
    };
    if (!manualMeta.title && d.title) setTitle(d.title.slice(0, 300));
    if (!manualMeta.board && d.board) setBoard(d.board.slice(0, 100));
    if (!manualMeta.career && d.career) setCareer(d.career.slice(0, 100));
    if (!manualMeta.subject && d.subject) setSubject(d.subject.slice(0, 120));
    if (!manualMeta.topic && d.topic) setTopic(d.topic.slice(0, 200));
    const detectedYear = Number(d.year);
    if (!manualMeta.year && detectedYear >= 1990 && detectedYear <= 2035) {
      setYear(Math.trunc(detectedYear));
    }
  };

  /**
   * Confere o link antes de extrair: baixa, classifica e diz se aquilo é
   * prova. Falha aqui é informativa, não bloqueante — o operador decide.
   */
  const handleInspectUrl = async () => {
    const url = pdfUrl.trim();
    if (!url) {
      setErrorMsg('Cole o link do PDF antes de analisar.');
      return;
    }
    if (actionLocks.current.has('pdf:inspect')) return;
    actionLocks.current.add('pdf:inspect');
    setInspectingUrl(true);
    setErrorMsg(null);
    setUrlInspect(null);
    try {
      const data = await apiFetch<UrlInspection>('/api/pdfs/inspect-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      setUrlInspect(data);
      if (!data.classification.isExam) {
        setErrorMsg(
          `O link respondeu com um PDF, mas não parece uma prova: ${data.classification.reason}`,
        );
      }
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Não foi possível analisar o link.');
    } finally {
      actionLocks.current.delete('pdf:inspect');
      setInspectingUrl(false);
    }
  };

  const newQueueId = () =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const entryLabel = (entry: PdfQueueEntry): string => {
    if (entry.file) return entry.file.name;
    try {
      const parsed = new URL(entry.url);
      return `${parsed.hostname}${parsed.pathname}`.slice(0, 90);
    } catch {
      return entry.url || 'Prova por link';
    }
  };

  const entryKeyMode = (entry: PdfQueueEntry): 'none' | 'file' | 'url' | 'text' =>
    entry.answerKeyMode;

  const addFilesToQueue = (files: File[]) => {
    if (files.length === 0) return;
    setPdfQueue((prev) => [
      ...prev,
      ...files.map((file) => ({
        id: newQueueId(),
        file,
        url: '',
        answerKeyMode: 'none' as const,
        answerKeyFile: null,
        answerKeyUrl: '',
        answerKeyText: '',
      })),
    ]);
  };

  const addUrlToQueue = () => {
    const url = pdfUrl.trim();
    if (!url) {
      setErrorMsg('Cole o link do PDF antes de adicionar à fila.');
      return;
    }
    setPdfQueue((prev) => [
      ...prev,
      {
        id: newQueueId(),
        file: null,
        url,
        answerKeyMode: 'none',
        answerKeyFile: null,
        answerKeyUrl: '',
        answerKeyText: '',
      },
    ]);
    setPdfUrl('');
    setUrlInspect(null);
  };

  const updateQueueEntry = (id: string, patch: Partial<PdfQueueEntry>) => {
    setPdfQueue((prev) => prev.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));
  };

  const removeQueueEntry = (id: string) => {
    setPdfQueue((prev) => prev.filter((entry) => entry.id !== id));
  };

  const handleExtractPdf = async (e: React.FormEvent) => {
    e.preventDefault();
    // O link digitado mas ainda não adicionado também é aceito: evita que o
    // operador preencha o campo e o botão "não faça nada".
    const effectiveQueue: PdfQueueEntry[] = [...pdfQueue];
    const draftUrl = pdfUrl.trim();
    if (draftUrl && !pdfQueue.some((entry) => entry.url === draftUrl)) {
      effectiveQueue.push({
        id: newQueueId(),
        file: null,
        url: draftUrl,
        answerKeyMode: 'none',
        answerKeyFile: null,
        answerKeyUrl: '',
        answerKeyText: '',
      });
    }
    if (effectiveQueue.length === 0) {
      setErrorMsg('Adicione ao menos um PDF ou cole o link do arquivo.');
      return;
    }
    const invalidKey = effectiveQueue.find(
      (entry) =>
        (entry.answerKeyMode === 'file' && !entry.answerKeyFile) ||
        (entry.answerKeyMode === 'url' && !entry.answerKeyUrl.trim()) ||
        (entry.answerKeyMode === 'text' && !entry.answerKeyText.trim()),
    );
    if (invalidKey) {
      setErrorMsg(
        `Complete o gabarito de "${entryLabel(invalidKey)}" ou mude para "Sem gabarito".`,
      );
      return;
    }

    if (actionLocks.current.has('pdf:extract')) return;
    actionLocks.current.add('pdf:extract');
    const formTitle =
      title.trim() ||
      effectiveQueue[0]?.file?.name.replace(/\.pdf$/i, '') ||
      'Prova importada por link';
    const abortController = new AbortController();
    extractAbortRef.current = abortController;
    setExtracting(true);
    setErrorMsg(null);
    setStatusMsg(null);

    const accumulated: ExtractedDraft[] = [];
    const seen = new Set<string>();
    let successes = 0;
    let duplicates = 0;
    let chunks = 0;
    let textLayerUsed = false;
    let annulledTotal = 0;
    let sawProvidedKey = false;
    let sawLookupKey = false;
    const failures: string[] = [];

    try {
      for (let i = 0; i < effectiveQueue.length; i += 1) {
        const entry = effectiveQueue[i];
        if (!entry) continue;
        const label = entryLabel(entry);
        setExtractProgress({ current: i + 1, total: effectiveQueue.length, fileName: label });

        const formData = new FormData();
        if (entry.file) formData.append('file', entry.file);
        if (entry.url) formData.append('sourceUrl', entry.url);
        formData.append('title', formTitle);
        formData.append('board', board);
        formData.append('career', career);
        formData.append('year', String(year));
        formData.append('subject', subject);
        formData.append('topic', topic);
        if (entry.answerKeyMode === 'file' && entry.answerKeyFile) {
          formData.append('answerKeyFile', entry.answerKeyFile);
        }
        if (entry.answerKeyMode === 'url' && entry.answerKeyUrl.trim()) {
          formData.append('answerKeyUrl', entry.answerKeyUrl.trim());
        }
        if (entry.answerKeyMode === 'text' && entry.answerKeyText.trim()) {
          formData.append('answerKeyText', entry.answerKeyText.trim());
        }

        try {
          const data = await apiFetch<PdfExtractResponse>('/api/pdfs/extract', {
            method: 'POST',
            body: formData,
            signal: abortController.signal,
          });

          for (const item of data.questions || data.extracted || []) {
            const fingerprint = draftFingerprint(item.statement);
            if (!fingerprint || seen.has(fingerprint) || accumulated.length >= MAX_DRAFTS) continue;
            seen.add(fingerprint);
            accumulated.push(item);
          }

          setDrafts([...accumulated]);
          applyDetectedMetadata(data.detected);
          if (data.answerKeySource === 'provided') sawProvidedKey = true;
          if (data.answerKeySource === 'lookup') sawLookupKey = true;
          duplicates += data.duplicateCount || 0;
          chunks += data.chunksProcessed || 0;
          annulledTotal += data.annulledCount || 0;
          textLayerUsed = textLayerUsed || Boolean(data.textLayerUsed);
          successes += 1;
        } catch (err: any) {
          if (abortController.signal.aborted) break;
          failures.push(`${label}: ${err?.message || 'falha na extração'}`);
        }
      }

      setErrorMsg(failures.length > 0 ? failures.join(' · ') : null);
      if (abortController.signal.aborted) {
        setStatusMsg('Extração cancelada pelo usuário.');
      } else if (successes > 0) {
        const source: 'provided' | 'lookup' | 'inferred' = sawProvidedKey
          ? 'provided'
          : sawLookupKey
            ? 'lookup'
            : 'inferred';
        setAnswerKeySource(source);
        const details = [`${accumulated.length} questões extraídas de ${successes} PDF(s)`];
        if (duplicates > 0) details.push(`${duplicates} repetições removidas`);
        if (annulledTotal > 0) details.push(`${annulledTotal} questão(ões) anulada(s)`);
        if (textLayerUsed) details.push(`${chunks} trecho(s) processado(s)`);
        else details.push('PDF sem camada de texto: análise direta da IA');
        if (source === 'provided') details.push('gabarito externo aplicado');
        else if (source === 'lookup')
          details.push('gabarito localizado automaticamente — confirme na curadoria');
        else details.push('gabarito inferido pela IA — revise');
        setStatusMsg(`${details.join(' · ')}. Revise e edite abaixo antes de gravar.`);
      }
    } finally {
      extractAbortRef.current = null;
      actionLocks.current.delete('pdf:extract');
      setExtractProgress(null);
      setExtracting(false);
    }
  };

  const handleCommitDrafts = async () => {
    if (drafts.length === 0) return;
    if (drafts.length > MAX_DRAFTS) {
      setErrorMsg(`Remova questões até atingir o limite de ${MAX_DRAFTS} por importação.`);
      return;
    }
    if (actionLocks.current.has('pdf:commit')) return;
    actionLocks.current.add('pdf:commit');
    setCommitting(true);
    setErrorMsg(null);
    try {
      const res = await repos.pdfImports.commitExtracted(user.uid, {
        title: title.trim() || pdfQueue[0]?.file?.name.replace(/\.pdf$/i, '') || 'Prova Importada',
        fileName:
          pdfQueue
            .map((entry) => entryLabel(entry))
            .join(', ')
            .slice(0, 300) || 'prova.pdf',
        board,
        career,
        year,
        origin: materialOrigin,
        sourceKind: materialOrigin === 'doctrine' ? 'estudo' : 'concurso',
        hasAnswerKey: pdfQueue.some((entry) => entryKeyMode(entry) !== 'none'),
        items: drafts,
      });
      if (res.user) onUserUpdated(res.user);
      setStatusMsg(
        `${res.insertedCount} questões salvas para curadoria (+60 XP conquistados). ` +
          'A aprovação da resposta é necessária para entrar em simulados e XP.',
      );
      setDrafts([]);
      setPdfQueue([]);
      setAnswerKeySource(null);
      setTitle('');
      setEditingDraftIndex(null);
      onQuestionsAdded();
      await loadMetadata();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao salvar questões.');
    } finally {
      actionLocks.current.delete('pdf:commit');
      setCommitting(false);
    }
  };

  const handleRunScraper = async (payload: {
    id: string;
    sourceName?: string;
    sourceUrl?: string;
    board?: string;
    career?: string;
    quantity?: number;
    mode?: 'single' | 'multiple';
    sources?: Array<{
      id: string;
      sourceName: string;
      sourceUrl: string;
      board: string;
      career: string;
      quantity?: number;
    }>;
  }) => {
    if (actionLocks.current.has('scraper:run')) return;
    actionLocks.current.add('scraper:run');
    setRunningScrapeId(payload.id);
    setErrorMsg(null);
    setStatusMsg(null);
    const abortController = new AbortController();
    scrapeAbortRef.current = abortController;
    try {
      const body: {
        mode?: 'single' | 'multiple';
        sources?: Array<{
          sourceName: string;
          sourceUrl: string;
          board: string;
          career: string;
          quantity?: number;
        }>;
        sourceName?: string;
        sourceUrl?: string;
        board?: string;
        career?: string;
        quantity?: number;
      } = {};

      if (payload.mode === 'multiple' && payload.sources && payload.sources.length > 1) {
        body.mode = 'multiple';
        body.sources = payload.sources.map((s) => ({
          sourceName: s.sourceName,
          sourceUrl: s.sourceUrl,
          board: s.board,
          career: s.career,
          quantity: s.quantity ?? scrapeQuantity,
        }));
      } else {
        body.sourceName = payload.sourceName ?? '';
        body.sourceUrl = payload.sourceUrl ?? '';
        body.board = payload.board ?? '';
        body.career = payload.career ?? '';
        body.quantity = payload.quantity ?? scrapeQuantity;
      }

      const scraped = await apiFetch<{
        mode: string;
        sourceName?: string;
        sourceUrl?: string;
        board?: string;
        career?: string;
        summary?: string;
        totalQuestions?: number;
        results?: Array<{
          sourceName: string;
          sourceUrl: string;
          board: string;
          career: string;
          fetchedTextLength: number;
          questions: {
            subject: string;
            topic: string;
            organ: string;
            difficulty: string;
            questionType: 'multiple_choice' | 'true_false';
            statement: string;
            options: { key: string; text: string }[];
            correctOption: string;
            commentary: string;
          }[];
          summary: string;
          metrics?: ScrapeMetrics;
          error?: string;
        }>;
        questions?: {
          subject: string;
          topic: string;
          organ: string;
          difficulty: string;
          questionType: 'multiple_choice' | 'true_false';
          statement: string;
          options: { key: string; text: string }[];
          correctOption: string;
          commentary: string;
        }[];
        metrics?: ScrapeMetrics;
      }>('/api/scraper/run', {
        method: 'POST',
        body: JSON.stringify(body),
        signal: abortController.signal,
      });

      if (scraped.mode === 'multiple' && scraped.results) {
        let totalInserted = 0;
        const logEntries: Array<{
          sourceName: string;
          found: number;
          inserted: number;
          status: 'ok' | 'error';
          error?: string | undefined;
          duplicatesDiscarded?: number | undefined;
          failed?: number | undefined;
          retries?: number | undefined;
          durationMs?: number | undefined;
          partial?: boolean | undefined;
          circuitBreaks?: number | undefined;
          partialReason?: 'none' | 'quarantine' | 'configuration' | 'transient' | undefined;
        }> = [];
        for (const result of scraped.results) {
          const found = result.questions.length;
          const saved = await repos.scraper.saveScraped(user.uid, {
            sourceName: result.sourceName,
            sourceUrl: result.sourceUrl,
            board: result.board,
            career: result.career,
            summary: result.summary,
            questions: result.questions,
            metrics: result.metrics,
          });
          const inserted = saved.insertedCount;
          totalInserted += inserted;
          logEntries.push({
            sourceName: result.sourceName,
            found,
            inserted,
            status: result.error ? 'error' : 'ok',
            error: result.error,
            duplicatesDiscarded:
              (result.metrics?.duplicatesDiscarded ?? 0) + (saved.duplicateCount ?? 0),
            failed: result.metrics?.failed,
            retries: result.metrics?.retries,
            durationMs: result.metrics?.durationMs,
            partial: result.metrics?.partial,
            circuitBreaks: result.metrics?.circuitBreaks,
            partialReason: result.metrics?.partialReason,
          });
        }
        setScrapeLog(logEntries);
        setScrapedPreview([]);
        const failedSources = logEntries.filter((entry) => entry.status === 'error').length;
        const partialSources = logEntries.filter(
          (entry) => entry.status === 'ok' && (entry.partial || (entry.failed ?? 0) > 0),
        ).length;
        if (failedSources > 0 || partialSources > 0) {
          const parts = [`${totalInserted} questões incorporadas`];
          if (partialSources > 0) {
            parts.push(
              `${partialSources} ${partialSources === 1 ? 'fonte parcial' : 'fontes parciais'}`,
            );
          }
          if (failedSources > 0) {
            parts.push(
              `${failedSources} ${failedSources === 1 ? 'fonte falhou' : 'fontes falharam'}`,
            );
          }
          setStatusMsg(
            `Coleta múltipla concluída com avisos: ${parts.join('; ')}. Veja o log abaixo.`,
          );
        } else {
          setStatusMsg(
            `Coleta múltipla finalizada: ${totalInserted} questões incorporadas de ${scraped.results.length} fontes.`,
          );
        }
        onQuestionsAdded();
        await loadMetadata();
      } else {
        const srcName = payload.sourceName ?? '';
        const srcUrl = payload.sourceUrl ?? '';
        const srcBoard = payload.board ?? '';
        const srcCareer = payload.career ?? '';
        const saved = await repos.scraper.saveScraped(user.uid, {
          sourceName: scraped.sourceName ?? srcName,
          sourceUrl: scraped.sourceUrl ?? srcUrl,
          board: scraped.board ?? srcBoard,
          career: scraped.career ?? srcCareer,
          summary: scraped.summary ?? '',
          questions: scraped.questions ?? [],
          metrics: scraped.metrics,
        });

        const found = scraped.questions?.length ?? 0;
        setScrapeLog([
          {
            sourceName: scraped.sourceName ?? srcName,
            found,
            inserted: saved.insertedCount,
            status: 'ok',
            duplicatesDiscarded:
              (scraped.metrics?.duplicatesDiscarded ?? 0) + (saved.duplicateCount ?? 0),
            failed: scraped.metrics?.failed,
            retries: scraped.metrics?.retries,
            durationMs: scraped.metrics?.durationMs,
            partial: scraped.metrics?.partial,
            circuitBreaks: scraped.metrics?.circuitBreaks,
            partialReason: scraped.metrics?.partialReason,
          },
        ]);
        setScrapedPreview(saved.questions);
        const missing = scraped.metrics?.failed ?? 0;
        if (scraped.metrics?.partial || missing > 0) {
          const reason =
            (scraped.metrics?.circuitBreaks ?? 0) > 0 ||
            scraped.metrics?.partialReason === 'quarantine'
              ? 'provedores temporariamente em quarentena'
              : scraped.metrics?.partialReason === 'configuration'
                ? 'falha de configuração ou contrato da IA'
                : 'falha transitória dos provedores';
          setStatusMsg(
            `Coleta parcial: ${saved.insertedCount} questões incorporadas e ${missing} não geradas por ${reason}. Nada foi publicado sem revisão.`,
          );
        } else {
          setStatusMsg(
            `Coleta finalizada: ${saved.insertedCount} questões incorporadas ao banco a partir de ${srcName || 'fonte oficial'}.`,
          );
        }
        onQuestionsAdded();
        await loadMetadata();
      }
    } catch (err: any) {
      if (abortController.signal.aborted) {
        setStatusMsg('Coleta cancelada pelo usuário.');
      } else {
        setErrorMsg(err?.message || 'Erro ao executar coleta oficial.');
      }
    } finally {
      scrapeAbortRef.current = null;
      actionLocks.current.delete('scraper:run');
      setRunningScrapeId(null);
    }
  };

  const handleCreateSource = async () => {
    if (!newSourceName.trim() || !newSourceUrl.trim()) {
      setNewSourceError('Informe nome e URL da fonte.');
      return;
    }
    try {
      setNewSourceError(null);
      await repos.scraper.createSource(user.uid, {
        sourceName: newSourceName.trim(),
        sourceUrl: newSourceUrl.trim(),
        board: newSourceBoard,
        career: newSourceCareer,
        description: newSourceDesc.trim() || null,
      });
      setNewSourceOpen(false);
      setNewSourceName('');
      setNewSourceUrl('');
      setNewSourceDesc('');
      await loadMetadata();
      setStatusMsg('Fonte oficial cadastrada com sucesso.');
    } catch (err: any) {
      setNewSourceError(err?.message || 'Não foi possível cadastrar a fonte.');
    }
  };

  const handleAiSearchSources = async () => {
    const query = aiSourceSearch.trim();
    if (!query) return;
    setAiSourcesLoading(true);
    setAiSourcesError(null);
    try {
      const res = await fetch(
        `${import.meta.env.VITE_API_BASE || '/api/v1'}/scraper/search-sources`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, board: newSourceBoard, career: newSourceCareer }),
        },
      );
      if (!res.ok) throw new Error('Falha ao buscar fontes com IA.');
      const data = await res.json();
      setAiSourcesSuggested(data.sources ?? []);
    } catch (err: any) {
      setAiSourcesError(err?.message || 'Não foi possível buscar fontes com IA.');
    } finally {
      setAiSourcesLoading(false);
    }
  };

  const handleConfirmDeletePdf = async () => {
    if (!pdfDeleteTarget) return;
    setDeletingPdf(true);
    setErrorMsg(null);
    try {
      await repos.pdfImports.deleteImport(pdfDeleteTarget.id);
      setPdfHistory((prev) => prev.filter((item) => item.id !== pdfDeleteTarget.id));
      setStatusMsg(
        `Caderno "${pdfDeleteTarget.title}" e suas questões vinculadas foram removidos.`,
      );
      setPdfDeleteTarget(null);
      onQuestionsAdded();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao excluir caderno PDF.');
    } finally {
      setDeletingPdf(false);
    }
  };

  const handleChangeUserRole = async (userId: string, nextRole: UserRole) => {
    setUpdatingRoleId(userId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await repos.users.updateUserRole(userId, nextRole, adminUsers);
      setAdminUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
      setStatusMsg(
        `Permissão de ${updated.displayName || updated.email} atualizada para ${
          nextRole === 'admin' ? 'Administrador' : nextRole === 'editor' ? 'Editor' : 'Estudante'
        }.`,
      );
      if (userId === currentUserId) {
        onUserUpdated({ ...user, role: updated.role });
        onQuestionsAdded();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao alterar permissão do usuário.');
    } finally {
      setUpdatingRoleId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {!isAdmin && mode === 'pdf'
              ? 'Estúdio Editorial de PDFs & Questões'
              : EDITORIAL_HEADINGS[mode].title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {EDITORIAL_HEADINGS[mode].subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAiSettings}
              title="Abrir Configurações > IA"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Bot className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Configurar IA
            </button>
          )}
          {mode === 'pdf' && (
            <button
              type="button"
              onClick={() => setManualModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Nova Questão Manual
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row">
        <aside className="lg:w-60 shrink-0">
          <nav aria-label="Seções editoriais" className="space-y-4 lg:sticky lg:top-4">
            {EDITORIAL_NAV_GROUPS.filter((group) => !group.adminOnly || isAdmin).map((group) => (
              <div key={group.title}>
                <p className="mb-2 hidden px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 lg:block">
                  {group.title}
                </p>
                <div className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
                  {group.items
                    .filter((item) => !item.adminOnly || isAdmin)
                    .map((item) => {
                      const Icon = item.icon;
                      const active = mode === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => setMode(item.key)}
                          aria-current={active ? 'page' : undefined}
                          className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 ring-1 ring-blue-200 dark:ring-blue-900'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="min-w-0">
                            <span className="block whitespace-nowrap text-xs font-semibold lg:text-sm">
                              <span className="lg:hidden">{item.shortLabel}</span>
                              <span className="hidden lg:inline">{item.label}</span>
                            </span>
                            <span className="hidden text-[11px] leading-snug text-slate-500 dark:text-slate-400 lg:block">
                              {item.description}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}
          </nav>
        </aside>

        <div className="min-w-0 flex-1 space-y-6">
          {mode === 'review' && <QuestionReviewPanel onReviewed={() => onQuestionsAdded()} />}

          {statusMsg && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div
              id="pdf-error-message"
              role="alert"
              aria-live="assertive"
              className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
            >
              {errorMsg}
            </div>
          )}

          {mode === 'review' ? null : mode === 'pdf' ? (
            <div className="space-y-6">
              <form
                onSubmit={handleExtractPdf}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      Nome da Prova ou Material
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => {
                        markManual('title');
                        setTitle(e.target.value);
                      }}
                      placeholder="Ex.: Prova TRF-1 Analista Judiciário"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="material-origin"
                      className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
                    >
                      Tipo de material
                    </label>
                    <select
                      id="material-origin"
                      value={materialOrigin}
                      onChange={(event) =>
                        setMaterialOrigin(event.target.value as 'official_exam' | 'doctrine')
                      }
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                    >
                      <option value="official_exam">Prova oficial (concurso)</option>
                      <option value="doctrine">Fonte de estudo (doutrina)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      Banca Organizadora (preenchida pela IA)
                    </label>
                    <input
                      list="pdf-board-options"
                      value={board}
                      onChange={(e) => {
                        markManual('board');
                        setBoard(e.target.value);
                      }}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                    />
                    <datalist id="pdf-board-options">
                      {PDF_BOARDS.map((option) => (
                        <option key={option} value={option} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      Carreira
                    </label>
                    <input
                      list="pdf-career-options"
                      value={career}
                      onChange={(e) => {
                        markManual('career');
                        setCareer(e.target.value);
                      }}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                    />
                    <datalist id="pdf-career-options">
                      {PDF_CAREERS.map((option) => (
                        <option key={option} value={option} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      Ano
                    </label>
                    <input
                      type="number"
                      min={1990}
                      max={2035}
                      value={year}
                      onChange={(e) => {
                        markManual('year');
                        setYear(Number(e.target.value));
                      }}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm font-mono-num text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      Disciplina (preenchida pela IA)
                    </label>
                    <input
                      list="pdf-subject-options"
                      value={subject}
                      onChange={(e) => {
                        markManual('subject');
                        setSubject(e.target.value);
                      }}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                    />
                    <datalist id="pdf-subject-options">
                      {PDF_SUBJECTS.map((option) => (
                        <option key={option} value={option} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      Assunto / Tópico
                    </label>
                    <input
                      type="text"
                      value={topic}
                      onChange={(e) => {
                        markManual('topic');
                        setTopic(e.target.value);
                      }}
                      placeholder="Ex.: Controle de Constitucionalidade"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="pdf-source-url"
                      className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200"
                    >
                      <Link2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      Ou cole o link do PDF
                    </label>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Qualquer endereço público. Você pode analisar o link antes de extrair.
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="pdf-source-url"
                      type="url"
                      inputMode="url"
                      value={pdfUrl}
                      aria-invalid={errorMsg ? true : undefined}
                      aria-describedby={errorMsg ? 'pdf-error-message' : undefined}
                      onChange={(e) => {
                        setPdfUrl(e.target.value);
                        setUrlInspect(null);
                      }}
                      placeholder="https://www.banca.gov.br/prova.pdf"
                      className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={handleInspectUrl}
                      disabled={inspectingUrl || !pdfUrl.trim()}
                      className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
                    >
                      {inspectingUrl ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-4 h-4" />
                      )}
                      Analisar link
                    </button>
                    <button
                      type="button"
                      onClick={addUrlToQueue}
                      disabled={!pdfUrl.trim()}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      <Plus className="w-4 h-4" />
                      Adicionar à fila
                    </button>
                  </div>
                  {urlInspect && (
                    <div
                      role="status"
                      aria-live="polite"
                      className={`rounded-lg border p-3 text-xs ${
                        urlInspect.classification.isExam
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                          : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                      }`}
                    >
                      <p className="font-semibold">
                        {urlInspect.classification.isExam
                          ? 'Prova reconhecida'
                          : 'Não parece uma prova'}{' '}
                        · {urlInspect.pages} página(s) ·{' '}
                        {(urlInspect.sizeBytes / 1024 / 1024).toFixed(1)} MB ·{' '}
                        {Math.round(urlInspect.classification.confidence * 100)}% de confiança
                      </p>
                      <p className="mt-1">{urlInspect.classification.reason}</p>
                      {urlInspect.finalUrl !== pdfUrl.trim() && (
                        <p className="mt-1 break-all opacity-80">
                          Destino após redirecionamentos: {urlInspect.finalUrl}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-8 cursor-pointer hover:border-blue-500 transition-colors">
                  <FileUp className="w-8 h-8 text-blue-600 dark:text-blue-400" />
                  <span className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Ou envie um ou mais PDFs (até 15 MB por arquivo)
                  </span>
                  <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Cada arquivo entra na fila com o próprio gabarito opcional
                  </span>
                  <input
                    type="file"
                    multiple
                    accept="application/pdf,.pdf"
                    className="hidden"
                    onChange={(e) => {
                      addFilesToQueue(Array.from(e.target.files || []));
                      e.target.value = '';
                    }}
                  />
                </label>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                      <FileCheck2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      Provas na fila ({pdfQueue.length})
                    </h3>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      O gabarito é opcional e vale apenas para a prova do próprio cartão
                    </span>
                  </div>

                  {pdfQueue.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                      Nenhuma prova adicionada. Envie arquivos ou adicione um link acima.
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {pdfQueue.map((entry) => (
                        <li
                          key={entry.id}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {entryLabel(entry)}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {entry.file
                                  ? `Arquivo · ${Math.round(entry.file.size / 1024)} KB`
                                  : 'Link público'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeQueueEntry(entry.id)}
                              aria-label={`Remover ${entryLabel(entry)}`}
                              className="rounded p-1 text-slate-500 hover:text-red-600 dark:hover:text-red-400"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,190px)_1fr] gap-2 sm:items-start">
                            <div>
                              <label
                                htmlFor={`answer-key-mode-${entry.id}`}
                                className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                              >
                                Gabarito desta prova
                              </label>
                              <select
                                id={`answer-key-mode-${entry.id}`}
                                value={entry.answerKeyMode}
                                onChange={(e) =>
                                  updateQueueEntry(entry.id, {
                                    answerKeyMode: e.target.value as PdfQueueEntry['answerKeyMode'],
                                    answerKeyFile: null,
                                    answerKeyUrl: '',
                                    answerKeyText: '',
                                  })
                                }
                                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
                              >
                                <option value="none">Sem gabarito (IA busca/infere)</option>
                                <option value="file">PDF do gabarito</option>
                                <option value="url">Link do gabarito</option>
                                <option value="text">Sequência digitada</option>
                              </select>
                            </div>

                            <div className="space-y-2">
                              {entry.answerKeyMode === 'file' && (
                                <label className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:border-blue-500 transition-colors">
                                  <FileCheck2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                                  <span className="truncate">
                                    {entry.answerKeyFile
                                      ? `${entry.answerKeyFile.name} · ${Math.round(entry.answerKeyFile.size / 1024)} KB`
                                      : 'Selecionar PDF do gabarito (até 15 MB)'}
                                  </span>
                                  <input
                                    type="file"
                                    accept="application/pdf,.pdf"
                                    className="hidden"
                                    onChange={(e) =>
                                      updateQueueEntry(entry.id, {
                                        answerKeyFile: e.target.files?.[0] || null,
                                      })
                                    }
                                  />
                                </label>
                              )}

                              {entry.answerKeyMode === 'url' && (
                                <input
                                  type="url"
                                  inputMode="url"
                                  value={entry.answerKeyUrl}
                                  onChange={(e) =>
                                    updateQueueEntry(entry.id, { answerKeyUrl: e.target.value })
                                  }
                                  placeholder="https://www.banca.gov.br/gabarito.pdf"
                                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                                />
                              )}

                              {entry.answerKeyMode === 'text' && (
                                <div className="space-y-1">
                                  <textarea
                                    value={entry.answerKeyText}
                                    onChange={(e) =>
                                      updateQueueEntry(entry.id, {
                                        answerKeyText: e.target.value,
                                      })
                                    }
                                    rows={3}
                                    placeholder="1-C, 2-E, 3-C, 4-E..."
                                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                                  />
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Aceito também como 01) C, 2. E etc. O gabarito é aplicado por
                                    número do item.
                                  </p>
                                </div>
                              )}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-3">
                  {extractProgress && (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      PDF {extractProgress.current}/{extractProgress.total}:{' '}
                      {extractProgress.fileName}
                    </span>
                  )}
                  <button
                    type="submit"
                    disabled={extracting || (pdfQueue.length === 0 && !pdfUrl.trim())}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {extracting && <Loader2 className="w-4 h-4 animate-spin" />}
                    {extracting
                      ? 'Extraindo em fila...'
                      : `Extrair Questões${
                          pdfQueue.length + (pdfUrl.trim() ? 1 : 0) > 1
                            ? ` (${pdfQueue.length + (pdfUrl.trim() ? 1 : 0)} provas)`
                            : ''
                        }`}
                  </button>
                  {extracting && (
                    <button
                      type="button"
                      onClick={() => extractAbortRef.current?.abort()}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" /> Cancelar extração
                    </button>
                  )}
                </div>
              </form>

              {drafts.length > 0 && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                        Revisão das Questões Extraídas ({drafts.length})
                      </h2>
                      {answerKeySource && (
                        <span
                          className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                            answerKeySource === 'provided'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : answerKeySource === 'lookup'
                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                                : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                          }`}
                        >
                          {answerKeySource === 'provided'
                            ? 'Gabarito oficial aplicado'
                            : answerKeySource === 'lookup'
                              ? 'Gabarito localizado automaticamente — confirme na curadoria'
                              : 'Gabarito inferido pela IA — revise'}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleCommitDrafts}
                      disabled={committing}
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <PlusCircle className="w-4 h-4" />
                      {committing
                        ? 'Gravando no banco...'
                        : `Salvar ${drafts.length} Questões no Banco`}
                    </button>
                  </div>

                  <div className="space-y-4">
                    {drafts.map((item, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-4">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                            <span className="font-semibold">#{idx + 1}</span>
                            {item.sourceNumber && (
                              <span className="rounded bg-slate-200 dark:bg-slate-800 px-1.5 py-0.5 font-mono-num">
                                item {item.sourceNumber}
                              </span>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>{item.subject}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.topic}</span>
                            <span aria-hidden="true">·</span>
                            <span>Gabarito: {item.correctOption}</span>
                            {item.answerKeyApplied && (
                              <span className="rounded bg-emerald-100 dark:bg-emerald-950/50 px-1.5 py-0.5 text-emerald-700 dark:text-emerald-300">
                                do gabarito
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setEditingDraftIndex(idx)}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40 cursor-pointer"
                              aria-label="Editar questão extraída"
                            >
                              <Pencil className="w-3.5 h-3.5" /> Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDrafts((prev) => prev.filter((_, i) => i !== idx));
                                setEditingDraftIndex(null);
                              }}
                              className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                              aria-label="Remover questão extraída"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <textarea
                          value={item.statement}
                          onChange={(e) =>
                            setDrafts((prev) =>
                              prev.map((d, i) =>
                                i === idx ? { ...d, statement: e.target.value } : d,
                              ),
                            )
                          }
                          rows={3}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-sm text-slate-900 dark:text-slate-100"
                        />

                        <div className="grid sm:grid-cols-2 gap-2 text-xs text-slate-700 dark:text-slate-300">
                          {item.options.map((o) => (
                            <div
                              key={o.key}
                              className={`rounded-md border px-3 py-2 ${
                                o.key === item.correctOption
                                  ? 'border-emerald-400 bg-emerald-50/60 dark:border-emerald-700 dark:bg-emerald-950/30 font-medium'
                                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                              }`}
                            >
                              <span className="font-mono-num font-bold mr-1.5">{o.key})</span>
                              {o.text}
                            </div>
                          ))}
                        </div>

                        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          <strong className="text-slate-800 dark:text-slate-200">
                            Comentário:
                          </strong>{' '}
                          {item.commentary}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Histórico de Cadernos PDF Importados
                </h2>
                {pdfHistory.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                    Nenhum PDF importado ainda. Envie sua primeira prova acima para alimentar seu
                    banco pessoal.
                  </p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2.5 pr-4">Material</th>
                          <th className="py-2.5 pr-4">Banca</th>
                          <th className="py-2.5 pr-4">Carreira</th>
                          <th className="py-2.5 pr-4 text-right">Questões</th>
                          <th className="py-2.5 pr-4 text-right">Data</th>
                          <th className="py-2.5 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {pdfHistory.map((h) => (
                          <tr key={h.id}>
                            <td className="py-3 pr-4 font-medium text-slate-900 dark:text-slate-100">
                              {h.title}
                            </td>
                            <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                              {h.board}
                            </td>
                            <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                              {h.career}
                            </td>
                            <td className="py-3 pr-4 text-right font-mono-num">
                              {h.extractedCount}
                            </td>
                            <td className="py-3 pr-4 text-right font-mono-num text-slate-500 dark:text-slate-400">
                              {new Date(h.createdAt).toLocaleDateString('pt-BR')}
                            </td>
                            <td className="py-3 text-right">
                              <button
                                type="button"
                                onClick={() => setPdfDeleteTarget(h)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                                title="Excluir caderno PDF e suas questões"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Excluir
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          ) : mode === 'scraper' && isAdmin ? (
            <div className="space-y-6">
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                {sources.map((src) => (
                  <div
                    key={src.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>{src.board}</span>
                        <span aria-hidden="true">·</span>
                        <span>{src.career}</span>
                      </div>
                      <h3 className="mt-2 text-base font-semibold text-slate-900 dark:text-white">
                        {src.name}
                      </h3>
                      <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                        {src.description}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={runningScrapeId !== null}
                      onClick={() =>
                        handleRunScraper({
                          id: src.id,
                          sourceName: src.name,
                          sourceUrl: src.url,
                          board: src.board,
                          career: src.career,
                          quantity: scrapeQuantity,
                        })
                      }
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {runningScrapeId === src.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Globe className="w-3.5 h-3.5" />
                      )}
                      {runningScrapeId === src.id ? 'Coletando...' : 'Executar Coleta Agora'}
                    </button>
                  </div>
                ))}
              </div>

              <button
                type="button"
                disabled={runningScrapeId !== null}
                onClick={() => setNewSourceOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3 h-3" /> Cadastrar Nova Fonte Oficial
              </button>

              {newSourceOpen && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                  <div className="flex items-center gap-2">
                    <Plus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                      Cadastrar Fonte Oficial
                    </h2>
                  </div>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Nome da fonte
                      </label>
                      <input
                        type="text"
                        value={newSourceName}
                        onChange={(e) => setNewSourceName(e.target.value)}
                        placeholder="Ex.: Cebraspe – Provas"
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm focus:border-blue-500 dark:focus:border-blue-500 focus:ring-1 focus:ring-blue-500 dark:focus:ring-blue-500/30 outline-none"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        URL oficial
                      </label>
                      <input
                        type="url"
                        value={newSourceUrl}
                        onChange={(e) => setNewSourceUrl(e.target.value)}
                        placeholder="https://www.exemplo.gov.br/concursos"
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm focus:border-blue-500 dark:focus:border-blue-500 focus:ring-1 focus:ring-blue-500 dark:focus:ring-blue-500/30 outline-none"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Banca
                      </label>
                      <select
                        value={newSourceBoard}
                        onChange={(e) => setNewSourceBoard(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm focus:border-blue-500 dark:focus:border-blue-500 focus:ring-1 focus:ring-blue-500 dark:focus:ring-blue-500/30 outline-none"
                      >
                        <option value="Cebraspe">Cebraspe</option>
                        <option value="FGV">FGV</option>
                        <option value="FCC">FCC</option>
                        <option value="Vunesp">Vunesp</option>
                        <option value="Cesgranrio">Cesgranrio</option>
                        <option value="Outro">Outro</option>
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Carreira
                      </label>
                      <select
                        value={newSourceCareer}
                        onChange={(e) => setNewSourceCareer(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm focus:border-blue-500 dark:focus:border-blue-500 focus:ring-1 focus:ring-blue-500 dark:focus:ring-blue-500/30 outline-none"
                      >
                        <option value="Tribunais">Tribunais</option>
                        <option value="Fiscal">Fiscal</option>
                        <option value="Administrativo">Administrativo</option>
                        <option value="Policial">Policial</option>
                        <option value="Bancos">Bancos</option>
                        <option value="TI">TI</option>
                        <option value="Outro">Outro</option>
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Descrição
                      </label>
                      <textarea
                        value={newSourceDesc}
                        onChange={(e) => setNewSourceDesc(e.target.value)}
                        placeholder="Descrição da fonte"
                        rows={2}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm focus:border-blue-500 dark:focus:border-blue-500 focus:ring-1 focus:ring-blue-500 dark:focus:ring-blue-500/30 outline-none"
                      />
                    </div>
                  </div>
                  {newSourceError && (
                    <p className="text-xs text-red-600 dark:text-red-400">{newSourceError}</p>
                  )}
                  <div className="flex items-center gap-2 md:flex-row md:justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setNewSourceOpen(false)}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={
                        runningScrapeId !== null || !newSourceName.trim() || !newSourceUrl.trim()
                      }
                      onClick={handleCreateSource}
                      className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                    >
                      Salvar Fonte
                    </button>
                  </div>
                </section>
              )}

              {sources.length > 1 && (
                <button
                  type="button"
                  disabled={runningScrapeId !== null}
                  onClick={() =>
                    handleRunScraper({
                      id: 'multi',
                      mode: 'multiple',
                      sources: sources.map((s) => ({
                        id: s.id,
                        sourceName: s.name,
                        sourceUrl: s.url,
                        board: s.board,
                        career: s.career,
                        quantity: scrapeQuantity,
                      })),
                    })
                  }
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors cursor-pointer w-full"
                >
                  {runningScrapeId === 'multi' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Zap className="w-3.5 h-3.5" />
                  )}
                  {runningScrapeId === 'multi' ? 'Paralelo...' : 'Rodar Todas em Paralelo'}
                </button>
              )}

              {runningScrapeId !== null && (
                <button
                  type="button"
                  onClick={() => scrapeAbortRef.current?.abort()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer w-full"
                >
                  <X className="w-3.5 h-3.5" /> Cancelar coleta em andamento
                </button>
              )}

              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Coleta Direta por URL Oficial Permitida
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <input
                    type="text"
                    value={customSourceName}
                    onChange={(e) => setCustomSourceName(e.target.value)}
                    placeholder="Nome da fonte"
                    className="md:col-span-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm"
                  />
                  <input
                    type="url"
                    value={customSourceUrl}
                    onChange={(e) => setCustomSourceUrl(e.target.value)}
                    placeholder="https://www.cebraspe.org.br/concursos"
                    className="md:col-span-5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm"
                  />
                  <select
                    value={customBoard}
                    onChange={(e) => setCustomBoard(e.target.value)}
                    className="md:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm"
                  >
                    <option value="Cebraspe">Cebraspe</option>
                    <option value="FGV">FGV</option>
                    <option value="FCC">FCC</option>
                    <option value="Vunesp">Vunesp</option>
                    <option value="Cesgranrio">Cesgranrio</option>
                  </select>
                  <input
                    type="number"
                    value={scrapeQuantity}
                    onChange={(e) =>
                      setScrapeQuantity(Math.min(Math.max(Number(e.target.value) || 1, 1), 20))
                    }
                    min="1"
                    max="20"
                    placeholder="qtd."
                    className="md:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm"
                  />
                  <button
                    type="button"
                    disabled={runningScrapeId !== null}
                    onClick={() =>
                      handleRunScraper({
                        id: 'custom',
                        sourceName: customSourceName,
                        sourceUrl: customSourceUrl,
                        board: customBoard,
                        career: customCareer,
                        quantity: scrapeQuantity,
                      })
                    }
                    className="md:col-span-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                  >
                    Coletar URL
                  </button>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>Carreira destino:</span>
                  <select
                    value={customCareer}
                    onChange={(e) => setCustomCareer(e.target.value)}
                    className="rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                  >
                    <option value="Tribunais">Tribunais</option>
                    <option value="Fiscal">Fiscal</option>
                    <option value="Administrativo">Administrativo</option>
                    <option value="Policial">Policial</option>
                    <option value="Bancos">Bancos</option>
                    <option value="TI">TI</option>
                  </select>
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Buscar Novas Fontes com IA
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <input
                    type="text"
                    value={aiSourceSearch}
                    onChange={(e) => setAiSourceSearch(e.target.value)}
                    placeholder="Ex.: concursos tribunais SP 2025"
                    className="md:col-span-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm"
                  />
                  <button
                    type="button"
                    disabled={aiSourcesLoading || !aiSourceSearch.trim()}
                    onClick={handleAiSearchSources}
                    className="md:col-span-3 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                  >
                    {aiSourcesLoading ? 'Buscando...' : 'Buscar com IA'}
                  </button>
                </div>
                {aiSourcesError && (
                  <p className="text-xs text-red-600 dark:text-red-400">{aiSourcesError}</p>
                )}
                {aiSourcesSuggested.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Fontes sugeridas pela IA:
                    </p>
                    {aiSourcesSuggested.map((s, i) => (
                      <div
                        key={i}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 flex items-start gap-3"
                      >
                        <div className="flex-1">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {s.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {s.url}
                          </p>
                          <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1">
                            {s.reason}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setNewSourceName(s.name);
                            setNewSourceUrl(s.url);
                            setNewSourceBoard(s.board);
                            setNewSourceCareer(s.career);
                            setNewSourceDesc(s.reason);
                            setNewSourceOpen(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" /> Cadastrar
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {scrapedPreview.length > 0 && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Questões Recém-Coletadas ({scrapedPreview.length})
                  </h2>
                  {scrapedPreview.map((q) => (
                    <div
                      key={q.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-sm"
                    >
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {q.code} · {q.board} · {q.subject} · Gabarito {q.correctOption}
                      </p>
                      <p className="mt-1.5 text-slate-900 dark:text-slate-100">{q.statement}</p>
                    </div>
                  ))}
                </section>
              )}

              {scrapeLog.length > 0 && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                      Log da Última Coleta
                    </h2>
                    <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-400">
                      {scrapeLog.reduce((t, e) => t + e.found, 0)} encontradas
                    </span>
                    <span className="rounded-full bg-emerald-100 dark:bg-emerald-950/50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                      {scrapeLog.reduce((t, e) => t + e.inserted, 0)} inseridas
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2.5 pr-4">Portal</th>
                          <th className="py-2.5 text-right">Encontradas</th>
                          <th className="py-2.5 text-right">Inseridas</th>
                          <th className="py-2.5 text-right">Dups</th>
                          <th className="py-2.5 text-right">Falhas</th>
                          <th className="py-2.5 text-right">Retries</th>
                          <th className="py-2.5 text-right">Tempo</th>
                          <th className="py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {scrapeLog.map((entry) => (
                          <tr key={entry.sourceName}>
                            <td className="py-3 pr-4 font-medium text-slate-900 dark:text-slate-100">
                              {entry.sourceName}
                            </td>
                            <td className="py-3 text-right font-mono-num text-slate-600 dark:text-slate-300">
                              {entry.found}
                            </td>
                            <td className="py-3 text-right font-mono-num text-emerald-600 dark:text-emerald-400">
                              {entry.inserted}
                            </td>
                            <td className="py-3 text-right font-mono-num text-amber-600 dark:text-amber-400">
                              {entry.duplicatesDiscarded ?? 0}
                            </td>
                            <td className="py-3 text-right font-mono-num text-slate-600 dark:text-slate-300">
                              {entry.failed ?? 0}
                            </td>
                            <td className="py-3 text-right font-mono-num text-slate-600 dark:text-slate-300">
                              {entry.retries ?? 0}
                            </td>
                            <td className="py-3 text-right font-mono-num text-slate-500 dark:text-slate-400">
                              {entry.durationMs !== undefined ? `${entry.durationMs}ms` : '—'}
                            </td>
                            <td className="py-3">
                              {entry.partial && (
                                <span className="mr-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                                  Parcial
                                </span>
                              )}
                              {entry.status === 'ok' ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="w-3 h-3" /> OK
                                </span>
                              ) : (
                                <span
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 dark:text-red-400"
                                  title={entry.error}
                                >
                                  <X className="w-3 h-3" /> Erro
                                </span>
                              )}
                              {entry.error && (
                                <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                                  {entry.error}
                                </p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Registro de Coletas Oficiais
                  </h2>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {scrapeHistory.length} registro(s)
                  </span>
                </div>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 pr-4">Portal Oficial</th>
                        <th className="py-2.5 pr-4">Banca / Carreira</th>
                        <th className="py-2.5 pr-4">Resumo</th>
                        <th className="py-2.5 text-right">Importadas</th>
                        <th className="py-2.5 text-right">Data</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {scrapeHistory
                        .slice(
                          scrapeHistoryPage * SCRAPE_HISTORY_PAGE_SIZE,
                          (scrapeHistoryPage + 1) * SCRAPE_HISTORY_PAGE_SIZE,
                        )
                        .map((job) => (
                          <tr key={job.id}>
                            <td className="py-3 pr-4 font-medium text-slate-900 dark:text-slate-100">
                              {job.sourceName}
                            </td>
                            <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                              {job.board} · {job.career}
                            </td>
                            <td className="py-3 pr-4 text-slate-500 dark:text-slate-400 max-w-md truncate">
                              {job.summary}
                            </td>
                            <td className="py-3 text-right font-mono-num font-semibold">
                              +{job.questionsImported}
                            </td>
                            <td className="py-3 text-right text-[10px] text-slate-500 dark:text-slate-400">
                              {new Date(job.ranAt).toLocaleString('pt-BR')}
                            </td>
                          </tr>
                        ))}
                      {scrapeHistory.length === 0 && (
                        <tr>
                          <td
                            colSpan={5}
                            className="py-8 text-center text-slate-500 dark:text-slate-400"
                          >
                            Nenhuma coleta registrada ainda.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {scrapeHistory.length > SCRAPE_HISTORY_PAGE_SIZE && (
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={scrapeHistoryPage === 0}
                      onClick={() => setScrapeHistoryPage((p) => p - 1)}
                      className="rounded-md border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      Anterior
                    </button>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Página {scrapeHistoryPage + 1}
                    </span>
                    <button
                      type="button"
                      disabled={
                        (scrapeHistoryPage + 1) * SCRAPE_HISTORY_PAGE_SIZE >= scrapeHistory.length
                      }
                      onClick={() => setScrapeHistoryPage((p) => p + 1)}
                      className="rounded-md border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      Próxima
                    </button>
                  </div>
                )}
              </section>
            </div>
          ) : isAdmin ? (
            <div className="space-y-6">
              <div className="grid md:grid-cols-3 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Administrador
                  </p>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    Acesso integral ao sistema: coletas em portais oficiais, envio/exclusão de PDFs,
                    CRUD de questões e controle de permissões.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">Editor</p>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    Pode cadastrar, editar e excluir questões do banco e enviar/gerenciar cadernos
                    em PDF, sem acesso a coletas oficiais ou gestão de contas.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    Estudante (Usuário)
                  </p>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    Acesso exclusivamente à aplicação de estudo (questões, simulados, painel IA e
                    comunidade) e edição do próprio perfil.
                  </p>
                </div>
              </div>

              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Contas Cadastradas e Níveis de Acesso ({adminUsers.length})
                </h2>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 pr-4">Usuário</th>
                        <th className="py-2.5 pr-4">E-mail</th>
                        <th className="py-2.5 pr-4">Progresso</th>
                        <th className="py-2.5 text-right">Nível de Permissão</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {adminUsers.map((u) => (
                        <tr key={u.id}>
                          <td className="py-3 pr-4 font-medium text-slate-900 dark:text-slate-100">
                            {u.displayName || u.email.split('@')[0]}
                            {u.id === currentUserId ? ' (Você)' : ''}
                          </td>
                          <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                            {u.email}
                          </td>
                          <td className="py-3 pr-4 font-mono-num text-xs text-slate-500 dark:text-slate-400">
                            Nível {u.level} · {u.xp} XP
                          </td>
                          <td className="py-3 text-right">
                            <select
                              value={u.role}
                              disabled={updatingRoleId === u.id}
                              onChange={(e) =>
                                handleChangeUserRole(u.id, e.target.value as UserRole)
                              }
                              aria-label={`Alterar permissão de ${u.email}`}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
                            >
                              <option value="admin">Administrador</option>
                              <option value="editor">Editor</option>
                              <option value="user">Estudante (Usuário)</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          ) : null}
        </div>
      </div>

      <QuestionFormModal
        open={editingDraftIndex !== null && Boolean(drafts[editingDraftIndex ?? -1])}
        currentUserUid={currentUserId}
        initialQuestion={
          editingDraftIndex !== null && drafts[editingDraftIndex]
            ? draftToFormInitial(drafts[editingDraftIndex], board, career, year)
            : null
        }
        draftMode
        hideImportMetadata
        onSaveDraft={(payload: QuestionMutationPayload) => {
          if (editingDraftIndex === null) return;
          setDrafts((prev) =>
            prev.map((draft, index) =>
              index === editingDraftIndex
                ? {
                    ...draft,
                    subject: payload.subject,
                    topic: payload.topic,
                    organ: payload.organ,
                    difficulty: payload.difficulty,
                    questionType: payload.questionType,
                    statement: payload.statement,
                    options: payload.optionsJson.map((option) => ({ ...option })),
                    correctOption: payload.correctOption,
                    commentary: payload.commentary,
                    answerKeyApplied:
                      payload.correctOption === draft.correctOption
                        ? draft.answerKeyApplied
                        : false,
                  }
                : draft,
            ),
          );
          setEditingDraftIndex(null);
          setStatusMsg('Questão atualizada na prévia.');
        }}
        onClose={() => setEditingDraftIndex(null)}
      />

      <QuestionFormModal
        open={manualModalOpen}
        currentUserUid={user.uid}
        initialQuestion={null}
        onSaved={(q) => {
          setStatusMsg(`Questão ${q.code} cadastrada manualmente no banco.`);
          onQuestionsAdded();
        }}
        onClose={() => setManualModalOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(pdfDeleteTarget)}
        title="Excluir Caderno PDF Importado"
        description={`Confirmar exclusão de "${pdfDeleteTarget?.title || ''}"? Todas as questões extraídas deste PDF também serão removidas do banco.`}
        confirmLabel="Excluir PDF"
        isBusy={deletingPdf}
        onConfirm={handleConfirmDeletePdf}
        onCancel={() => setPdfDeleteTarget(null)}
      />
    </div>
  );
};
