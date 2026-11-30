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
