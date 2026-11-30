import type {
  MemoryFinishResult,
  MemoryFlipPayload,
  MemoryFlipResult,
  MemoryStartInput,
  MemoryStartResult,
} from '../../shared/games/memory.ts';
import type {
  TrilhaAnswerPayload,
  TrilhaAnswerResult,
  TrilhaFinishResult,
  TrilhaStartInput,
  TrilhaStartResult,
} from '../../shared/games/trilha.ts';

/** Contrato HTTP da Trilha; `uid` é resolvido pela sessão, nunca enviado pelo cliente. */
export interface ITrilhaRepository {
  listTrilhaSubjects(uid: string): Promise<string[]>;
  startTrilha(uid: string, input: TrilhaStartInput): Promise<TrilhaStartResult>;
  answerTrilha(
    uid: string,
    runId: string,
    payload: TrilhaAnswerPayload,
  ): Promise<TrilhaAnswerResult>;
  finishTrilha(uid: string, runId: string): Promise<TrilhaFinishResult>;
}

/** Contrato HTTP da Memória; `uid` é resolvido pela sessão, nunca enviado pelo cliente. */
export interface IMemoryRepository {
  listMemorySubjects(uid: string): Promise<string[]>;
  startMemory(uid: string, input: MemoryStartInput): Promise<MemoryStartResult>;
  flipMemory(uid: string, runId: string, payload: MemoryFlipPayload): Promise<MemoryFlipResult>;
  finishMemory(uid: string, runId: string): Promise<MemoryFinishResult>;
}
