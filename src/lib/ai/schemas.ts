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
  type: z.enum(['expense', 'income']),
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

export function buildMagicLogGeminiSchema(): GeminiSchemaNode {
  return {
    type: 'OBJECT',
    required: ['items'],
    properties: {
      items: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          required: ['amountMajor', 'type', 'categoryId', 'merchant', 'dateIso', 'note', 'confidence'],
          properties: {
            amountMajor: { type: 'NUMBER' },
            type: { type: 'STRING', enum: ['expense', 'income'] },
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
          required: ['name', 'amountMajor'],
          properties: {
            name: { type: 'STRING' },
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
