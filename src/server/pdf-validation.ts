export const MAX_PDF_BYTES = 15 * 1024 * 1024;

const SIGNATURE_SEARCH_BYTES = 1024;
const PDF_VERSION = /^%PDF-\d\.\d/;

export class PdfValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfValidationError';
  }
}

/**
 * Confere magic bytes e trailer do PDF antes de enviar o arquivo à IA.
 * MIME e extensão continuam sendo verificados pelo multer; nenhum deles é
 * aceito como prova de que o conteúdo é realmente um PDF.
 */
export function validatePdfBuffer(buffer: Buffer): void {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new PdfValidationError('Arquivo PDF vazio ou inválido.');
  }

  const head = buffer
    .subarray(0, Math.min(SIGNATURE_SEARCH_BYTES, buffer.length))
    .toString('latin1');
  const signatureIndex = head.indexOf('%PDF-');
  if (signatureIndex < 0 || !PDF_VERSION.test(head.slice(signatureIndex))) {
    throw new PdfValidationError('O arquivo não é um PDF válido.');
  }

  const tailStart = Math.max(0, buffer.length - SIGNATURE_SEARCH_BYTES);
  const tail = buffer.subarray(tailStart).toString('latin1');
  if (!tail.includes('%%EOF')) {
    throw new PdfValidationError('PDF incompleto ou corrompido.');
  }
}
