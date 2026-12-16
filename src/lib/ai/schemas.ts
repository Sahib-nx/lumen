import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export interface GeminiSchemaNode {
  type: 'OBJECT' | 'ARRAY' | 'STRING' | 'NUMBER' | 'INTEGER' | 'BOOLEAN';
  properties?: Record<string, GeminiSchemaNode>;
  required?: string[];
  items?: GeminiSchemaNode;
  enum?: string[];
}

export const AiExtractedExpenseSchema = z.object({
  amountMajor: z.number().finite().positive(),
  type: z.enum(['expense', 'income', 'transfer']),
  account: z.enum(['bank', 'cash']).optional(),
  categoryId: z.string().min(1),
  merchant: z.string().min(1).max(80),
  dateIso: z.string().regex(isoDateRegex, 'Expected YYYY-MM-DD date'),
  note: z.string().max(160),
  confidence: z.number().finite().min(0).max(1),
});

export const MagicLogOutputSchema = z.object({
  items: z.array(AiExtractedExpenseSchema).min(1).max(10),
});

export const ReceiptLineItemSchema = z.object({
  name: z.string().min(1).max(100),
  normalizedName: z.string().min(1).max(80).optional(),
  quantity: z.number().finite().positive().optional(),
  unit: z.string().min(1).max(20).optional(),
  isDiscountOrTax: z.boolean().optional(),
  amountMajor: z.number().finite().nonnegative(),
});

export const ReceiptScanOutputSchema = z.object({
  merchant: z.string().min(1).max(80),
  dateIso: z.string().regex(isoDateRegex, 'Expected YYYY-MM-DD date'),
  totalMajor: z.number().finite().positive(),
  taxMajor: z.number().finite().nonnegative(),
  lineItems: z.array(ReceiptLineItemSchema).max(40),
  suggestedCategoryId: z.string().min(1),
  note: z.string().max(160),
  confidence: z.number().finite().min(0).max(1),
});

export const PaymentScreenshotOutputSchema = z.object({
  isPayment: z.boolean(),
  status: z.enum(['success', 'failed', 'pending', 'unknown']),
  direction: z.enum(['paid', 'received', 'unknown']),
  amount: z.number().finite().nonnegative(),
  payee: z.string().max(80),
  date: z.string().max(32),
  upiRef: z.string().max(80),
  category: z.string().max(64),
  confidence: z.number().finite().min(0).max(1),
});

export function buildMagicLogGeminiSchema(): GeminiSchemaNode {
  return {
    type: 'OBJECT',
    required: ['items'],
    properties: {
      items: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          required: ['amountMajor', 'type', 'account', 'categoryId', 'merchant', 'dateIso', 'note', 'confidence'],
          properties: {
            amountMajor: { type: 'NUMBER' },
            type: { type: 'STRING', enum: ['expense', 'income', 'transfer'] },
            account: { type: 'STRING', enum: ['bank', 'cash'] },
            categoryId: { type: 'STRING' },
            merchant: { type: 'STRING' },
            dateIso: { type: 'STRING' },
            note: { type: 'STRING' },
            confidence: { type: 'NUMBER' },
          },
        },
      },
    },
  };
}

export function buildReceiptGeminiSchema(): GeminiSchemaNode {
  return {
    type: 'OBJECT',
    required: [
      'merchant',
      'dateIso',
      'totalMajor',
      'taxMajor',
      'lineItems',
      'suggestedCategoryId',
      'note',
      'confidence',
    ],
    properties: {
      merchant: { type: 'STRING' },
      dateIso: { type: 'STRING' },
      totalMajor: { type: 'NUMBER' },
      taxMajor: { type: 'NUMBER' },
      lineItems: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          required: ['name', 'normalizedName', 'quantity', 'unit', 'isDiscountOrTax', 'amountMajor'],
          properties: {
            name: { type: 'STRING' },
            normalizedName: { type: 'STRING' },
            quantity: { type: 'NUMBER' },
            unit: { type: 'STRING' },
            isDiscountOrTax: { type: 'BOOLEAN' },
            amountMajor: { type: 'NUMBER' },
          },
        },
      },
      suggestedCategoryId: { type: 'STRING' },
      note: { type: 'STRING' },
      confidence: { type: 'NUMBER' },
    },
  };
}

export function buildPaymentScreenshotGeminiSchema(): GeminiSchemaNode {
  return {
    type: 'OBJECT',
    required: [
      'isPayment',
      'status',
      'direction',
      'amount',
      'payee',
      'date',
      'upiRef',
      'category',
      'confidence',
    ],
    properties: {
      isPayment: { type: 'BOOLEAN' },
      status: { type: 'STRING', enum: ['success', 'failed', 'pending', 'unknown'] },
      direction: { type: 'STRING', enum: ['paid', 'received', 'unknown'] },
      amount: { type: 'NUMBER' },
      payee: { type: 'STRING' },
      date: { type: 'STRING' },
      upiRef: { type: 'STRING' },
      category: { type: 'STRING' },
      confidence: { type: 'NUMBER' },
    },
  };
}
