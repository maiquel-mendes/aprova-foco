import { describe, expect, it } from 'vitest';
import {
  normalizeBoard,
  normalizeCareer,
  normalizeDifficulty,
  normalizeQuestionFields,
  normalizeQuestionType,
  normalizeSubject,
} from '../../src/server/normalization.ts';

describe('normalização de valores de domínio', () => {
  describe('normalizeBoard', () => {
    it('aplica title case consistente', () => {
      expect(normalizeBoard('CEBRASPE')).toBe('Cebraspe');
      expect(normalizeBoard('cebraspe')).toBe('Cebraspe');
      expect(normalizeBoard('Cespe')).toBe('Cespe');
    });

    it('desconhecido vira title case', () => {
      expect(normalizeBoard('nova banca')).toBe('Nova Banca');
    });

    it('vazio retorna vazio', () => {
      expect(normalizeBoard('')).toBe('');
      expect(normalizeBoard(null)).toBe('');
    });
  });

  describe('normalizeCareer', () => {
    it('aplica title case consistente', () => {
      expect(normalizeCareer('tribunais')).toBe('Tribunais');
      expect(normalizeCareer('fiscal')).toBe('Fiscal');
    });

    it('vazio retorna vazio', () => {
      expect(normalizeCareer('')).toBe('');
      expect(normalizeCareer(null)).toBe('');
    });
  });

  describe('normalizeSubject', () => {
    it('remove prefixos genéricos e aplica title case', () => {
      expect(normalizeSubject('noções de direito constitucional')).toBe('Direito Constitucional');
      expect(normalizeSubject('introdução à direito constitucional')).toBe(
        'Direito Constitucional',
      );
      expect(normalizeSubject('direito constitucional')).toBe('Direito Constitucional');
    });

    it('disciplina sem prefixo apenas aplica title case', () => {
      expect(normalizeSubject('língua portuguesa')).toBe('Língua Portuguesa');
      expect(normalizeSubject('portuguesa')).toBe('Portuguesa');
    });
  });

  describe('normalizeDifficulty', () => {
    it('mapeia variantes para os 3 canônicos', () => {
      expect(normalizeDifficulty('Fácil')).toBe('Fácil');
      expect(normalizeDifficulty('facil')).toBe('Fácil');
      expect(normalizeDifficulty('Média')).toBe('Média');
      expect(normalizeDifficulty('medio')).toBe('Média');
      expect(normalizeDifficulty('dificil')).toBe('Difícil');
    });

    it('desconhecido vira Média', () => {
      expect(normalizeDifficulty('')).toBe('Média');
      expect(normalizeDifficulty('qualquer coisa')).toBe('Média');
    });
  });

  describe('normalizeQuestionType', () => {
    it('mapeia variantes', () => {
      expect(normalizeQuestionType('multiple_choice')).toBe('multiple_choice');
      expect(normalizeQuestionType('certo/errado')).toBe('true_false');
      expect(normalizeQuestionType('certo ou errado')).toBe('true_false');
    });
  });

  describe('normalizeQuestionFields', () => {
    it('retorna objeto pronto para insert/update', () => {
      const resultado = normalizeQuestionFields({
        board: 'cebraspe',
        career: 'fiscal',
        subject: 'noções de direito constitucional',
        topic: '  controle  de  constitucionalidade ',
        organ: '  stf  ',
        difficulty: 'medio',
        questionType: 'certo ou errado',
      });

      expect(resultado.board).toBe('Cebraspe');
      expect(resultado.career).toBe('Fiscal');
      expect(resultado.subject).toBe('Direito Constitucional');
      expect(resultado.topic).toBe('controle de constitucionalidade');
      expect(resultado.organ).toBe('stf');
      expect(resultado.difficulty).toBe('Média');
      expect(resultado.questionType).toBe('true_false');
    });
  });
});
