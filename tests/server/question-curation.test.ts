import { describe, expect, it } from 'vitest';
import {
  assertIndependentReviewer,
  buildQuestionWarnings,
  canonicalQuestionKey,
  canScoreQuestion,
  checkAnswerKeyDivergence,
  normalizeQuestionText,
  normalizeSearchText,
  sourceLabelFor,
  WARNING_CODES,
} from '../../src/server/questions/curation.ts';

describe('regras puras de curadoria de questões', () => {
  it('normaliza texto para dedupe sem acento, caixa ou pontuação', () => {
    expect(normalizeQuestionText('  Questões  de DIREITO, Constitucional! ')).toBe(
      'questoes de direito constitucional',
    );
    expect(
      canonicalQuestionKey('São Paulo?', [
        { key: 'A', text: 'Azul' },
        { key: 'B', text: 'Verde' },
      ]),
    ).toBe(
      canonicalQuestionKey('sao paulo', [
        { key: 'B', text: 'VERDE' },
        { key: 'A', text: 'azul' },
      ]),
    );
  });

  it('normaliza acentos com o mesmo mapa do translate() da migração', () => {
    expect(normalizeSearchText('ação')).toBe('acao');
    expect(normalizeSearchText('direção')).toBe('direcao');
    expect(normalizeSearchText('índice')).toBe('indice');
    expect(normalizeSearchText('órgão')).toBe('orgao');
    expect(normalizeSearchText('Útil')).toBe('Util');
    expect(normalizeSearchText('Ética')).toBe('Etica');
    expect(normalizeSearchText('ç')).toBe('c');
  });

  it('usa rótulos pt-BR sem mencionar IA', () => {
    expect(sourceLabelFor('official_exam', 'concurso', 'answer_key')).toBe(
      'Prova oficial · gabarito',
    );
    expect(sourceLabelFor('official_exam', 'concurso', 'ai_inferred')).toBe(
      'Prova oficial · resposta validada',
    );
    expect(sourceLabelFor('doctrine', 'estudo', 'ai_inferred')).toBe('Fonte de estudo · Doutrina');
  });

  it('só pontua gabarito ou inferência aprovada por humano', () => {
    expect(canScoreQuestion({ status: 'approved', answerOrigin: 'answer_key' })).toBe(true);
    expect(
      canScoreQuestion({
        status: 'approved',
        answerOrigin: 'ai_inferred',
        answerApprovedBy: 'curador',
      }),
    ).toBe(true);
    expect(canScoreQuestion({ status: 'approved', answerOrigin: 'ai_inferred' })).toBe(false);
    expect(canScoreQuestion({ status: 'in_review', answerOrigin: 'answer_key' })).toBe(false);
    expect(canScoreQuestion({ status: 'approved', answerOrigin: null })).toBe(true);
  });

  it('gabarito prevalece e divergência gera aviso', () => {
    const check = checkAnswerKeyDivergence('B', 'c');
    expect(check).toEqual({ diverged: true, inferredOption: 'B', keyOption: 'C' });
    expect(checkAnswerKeyDivergence('C', 'c').diverged).toBe(false);
    expect(buildQuestionWarnings({ diverged: true, hasAnswerKey: true })).toContain(
      WARNING_CODES.AI_DIVERGENCE,
    );
    expect(buildQuestionWarnings({ hasAnswerKey: false, hasInferredAnswer: true })).toContain(
      WARNING_CODES.NO_ANSWER_KEY,
    );
    expect(
      buildQuestionWarnings({
        hasAnswerKey: false,
        hasInferredAnswer: true,
        confidence: 0.4,
      }),
    ).toContain(WARNING_CODES.LOW_CONFIDENCE);
  });

  it('impede que o autor revise o próprio item ou lote', () => {
    expect(() =>
      assertIndependentReviewer({ reviewerId: 'u1', createdBy: 'u2', batchCreatedBy: 'u2' }),
    ).not.toThrow();
    expect(() => assertIndependentReviewer({ reviewerId: 'u1', createdBy: 'u1' })).toThrow(
      /independente/,
    );
    expect(() => assertIndependentReviewer({ reviewerId: 'u1', batchCreatedBy: 'u1' })).toThrow(
      /independente/,
    );
  });
});
