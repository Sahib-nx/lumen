import { Schema, type ObjectSchema } from '@react-native-firebase/ai';
import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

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

export function buildMagicLogGeminiSchema(): ObjectSchema {
  return Schema.object({
    properties: {
      items: Schema.array({
        items: Schema.object({
          properties: {
            amountMajor: Schema.number(),
            type: Schema.enumString({ enum: ['expense', 'income'] }),
            categoryId: Schema.string(),
            merchant: Schema.string(),
            dateIso: Schema.string(),
            note: Schema.string(),
            confidence: Schema.number(),
          },
        }),
      }),
    },
  });
}

export function buildReceiptGeminiSchema(): ObjectSchema {
  return Schema.object({
    properties: {
      merchant: Schema.string(),
      dateIso: Schema.string(),
      totalMajor: Schema.number(),
      taxMajor: Schema.number(),
      lineItems: Schema.array({
        items: Schema.object({
          properties: {
            name: Schema.string(),
            amountMajor: Schema.number(),
          },
        }),
      }),
      suggestedCategoryId: Schema.string(),
      note: Schema.string(),
      confidence: Schema.number(),
    },
  });
}
