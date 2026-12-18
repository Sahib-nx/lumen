import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const boundedString = (maxLen: number) =>
  z.string().transform((val) => {
    const trimmed = val.trim();
    return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
  });

const boundedRequiredString = (maxLen: number) =>
  z
    .string()
    .transform((val) => {
      const trimmed = val.trim();
      return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
    })
    .refine((val) => val.length >= 1, 'Expected non-empty text');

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
  categoryId: boundedRequiredString(48),
  merchant: boundedRequiredString(80),
  dateIso: z
    .string()
    .transform((v) => v.trim())
    .refine((v) => isoDateRegex.test(v), 'Expected YYYY-MM-DD date'),
  note: boundedString(160),
  confidence: z.number().finite().min(0).max(1),
});

export const MagicLogOutputSchema = z.object({
  items: z.array(AiExtractedExpenseSchema).min(1).max(10),
});

export const NaturalAiEditCommandSchema = z.object({
  fromAmountMajor: z.number().finite().positive().optional(),
  toAmountMajor: z.number().finite().positive().optional(),
  targetDescription: boundedString(80).optional(),
  toMerchant: boundedString(80).optional(),
  toCategoryId: boundedString(48).optional(),
  toAccount: z.enum(['bank', 'cash']).optional(),
  toDateIso: z
    .string()
    .transform((v) => v.trim())
    .refine((v) => v === '' || isoDateRegex.test(v), 'Expected YYYY-MM-DD date')
    .optional(),
  targetType: z.enum(['expense', 'income', 'transfer']).optional(),
  useLast: z.boolean().optional(),
});

export const NaturalAiDeleteCommandSchema = z.object({
  amountMajor: z.number().finite().positive().optional(),
  targetDescription: boundedString(80).optional(),
  targetType: z.enum(['expense', 'income', 'transfer']).optional(),
  onlyLast: z.boolean().optional(),
});

export const NaturalAiCommandSchema = z.object({
  action: z.enum(['create', 'edit', 'delete', 'clarify']),
  clarificationQuestion: boundedString(220).optional(),
  items: z.array(AiExtractedExpenseSchema).max(10).optional(),
  editCommand: NaturalAiEditCommandSchema.optional(),
  deleteCommand: NaturalAiDeleteCommandSchema.optional(),
});

export type NaturalAiCommandOutput = z.infer<typeof NaturalAiCommandSchema>;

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

export function buildNaturalAiCommandGeminiSchema(): GeminiSchemaNode {
  return {
    type: 'OBJECT',
    required: ['action'],
    properties: {
      action: { type: 'STRING', enum: ['create', 'edit', 'delete', 'clarify'] },
      clarificationQuestion: { type: 'STRING' },
      items: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          required: [
            'amountMajor',
            'type',
            'account',
            'categoryId',
            'merchant',
            'dateIso',
            'note',
            'confidence',
          ],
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
      editCommand: {
        type: 'OBJECT',
        properties: {
          fromAmountMajor: { type: 'NUMBER' },
          toAmountMajor: { type: 'NUMBER' },
          targetDescription: { type: 'STRING' },
          toMerchant: { type: 'STRING' },
          toCategoryId: { type: 'STRING' },
          toAccount: { type: 'STRING', enum: ['bank', 'cash'] },
          toDateIso: { type: 'STRING' },
          targetType: { type: 'STRING', enum: ['expense', 'income', 'transfer'] },
          useLast: { type: 'BOOLEAN' },
        },
      },
      deleteCommand: {
        type: 'OBJECT',
        properties: {
          amountMajor: { type: 'NUMBER' },
          targetDescription: { type: 'STRING' },
          targetType: { type: 'STRING', enum: ['expense', 'income', 'transfer'] },
          onlyLast: { type: 'BOOLEAN' },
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
