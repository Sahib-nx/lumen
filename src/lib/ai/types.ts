import type { AccountType, TransactionType } from '@/types/finance';

export type AiErrorKind =
  | 'missing_key'
  | 'invalid_key'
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

export type GeminiRestPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

export interface AiExtractedExpense {
  amountMajor: number;
  type: TransactionType;
  account?: AccountType;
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
  normalizedName?: string;
  quantity?: number;
  unit?: string;
  isDiscountOrTax?: boolean;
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

export type PaymentScreenshotStatus = 'success' | 'failed' | 'pending' | 'unknown';
export type PaymentScreenshotDirection = 'paid' | 'received' | 'unknown';

export interface PaymentScreenshotOutput {
  isPayment: boolean;
  status: PaymentScreenshotStatus;
  direction: PaymentScreenshotDirection;
  amount: number;
  payee: string;
  date: string;
  upiRef: string;
  category: string;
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
