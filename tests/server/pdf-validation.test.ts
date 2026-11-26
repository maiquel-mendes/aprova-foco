import { describe, expect, it } from 'vitest';
import { MAX_PDF_BYTES, validatePdfBuffer } from '../../src/server/pdf-validation.ts';

function pdf(extraHeader = ''): Buffer {
  return Buffer.from(`${extraHeader}%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF\n`, 'latin1');
}

describe('validatePdfBuffer', () => {
  it('aceita PDF com assinatura e trailer válidos', () => {
    expect(() => validatePdfBuffer(pdf())).not.toThrow();
  });

  it('aceita assinatura após até 1024 bytes iniciais', () => {
    const prefix = '% comentário'.padEnd(1000, ' ');
    expect(() => validatePdfBuffer(pdf(prefix))).not.toThrow();
  });

  it('rejeita arquivo vazio e HTML disfarçado de PDF', () => {
    expect(() => validatePdfBuffer(Buffer.alloc(0))).toThrow(/vazio/);
    expect(() => validatePdfBuffer(Buffer.from('<html><body>nao é pdf</body></html>'))).toThrow(
      /não é um PDF/,
    );
  });

  it('rejeita assinatura fora dos primeiros 1024 bytes', () => {
    const buffer = Buffer.concat([
      Buffer.alloc(1025, 0x20),
      Buffer.from('%PDF-1.4\n%%EOF\n', 'latin1'),
    ]);
    expect(() => validatePdfBuffer(buffer)).toThrow(/não é um PDF/);
  });

  it('rejeita versão inválida e PDF sem trailer', () => {
    expect(() => validatePdfBuffer(Buffer.from('%PDF-x.y\n%%EOF', 'latin1'))).toThrow(
      /não é um PDF/,
    );
    expect(() => validatePdfBuffer(Buffer.from('%PDF-1.4\n1 0 obj\n', 'latin1'))).toThrow(
      /incompleto/,
    );
  });

  it('mantém o limite de 15 MB documentado', () => {
    expect(MAX_PDF_BYTES).toBe(15 * 1024 * 1024);
  });
});
