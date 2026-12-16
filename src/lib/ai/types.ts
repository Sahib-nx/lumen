export type AiErrorKind =
  | 'quota'
  | 'offline'
  | 'timeout'
  | 'validation'
  | 'unavailable'
  | 'unknown';

export class AiServiceError extends Error {
  readonly kind: AiErrorKind;

  constructor(kind: AiErrorKind, message: string) {
    super(message);
    this.name = 'AiServiceError';
    this.kind = kind;
  }
}

export interface AiExtractedExpense {
  amountMajor: number;
  type: 'expense' | 'income';
  categoryId: string;
  merchant: string;
  dateIso: string;
  note: string;
  confidence: number;
  learnedFromMemory?: boolean;
}

export interface MagicLogOutput {
  items: AiExtractedExpense[];
}

export interface ReceiptLineItem {
  name: string;
  amountMajor: number;
}

export interface ReceiptScanOutput {
  merchant: string;
  dateIso: string;
  totalMajor: number;
  taxMajor: number;
  lineItems: ReceiptLineItem[];
  suggestedCategoryId: string;
  note: string;
  confidence: number;
  learnedFromMemory?: boolean;
}

export interface QueuedAiLogEntry {
  id: string;
  text: string;
  source: 'text' | 'voice';
  createdAtIso: string;
  status: 'pending' | 'processing' | 'ready' | 'failed';
  items?: AiExtractedExpense[];
  errorMessage?: string;
}
