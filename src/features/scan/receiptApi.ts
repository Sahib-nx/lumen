import type { InlineDataPart } from '@react-native-firebase/ai';

import {
  buildReceiptGeminiSchema,
  generateStructuredJson,
  hashAiInput,
  lookupMerchantCategory,
  ReceiptScanOutputSchema,
  type ReceiptScanOutput,
} from '@/lib/ai';
import { getDayKey } from '@/lib/utils/date';
import type { Category } from '@/types/finance';

function buildReceiptSystemPrompt(categories: readonly Category[], todayIso: string): string {
  const catList = categories.map((c) => `- "${c.id}": ${c.name} ${c.emoji}`).join('\n');
  return [
    'You are Lumen Receipt OCR. Extract structured transaction details from this receipt photo.',
    `Fallback date if missing or illegible: ${todayIso}. Output dateIso strictly as YYYY-MM-DD.`,
    'Extract totalMajor as the final paid total, taxMajor as tax (0 if not shown), and itemized lineItems.',
    'Choose suggestedCategoryId strictly from:',
    catList,
    'Keep merchant concise (e.g. "Third Wave Coffee", "DMart"). Keep note under 120 chars.',
  ].join('\n');
}

export async function analyzeReceiptImage(
  base64: string,
  mimeType: 'image/jpeg' | 'image/png',
  categories: readonly Category[]
): Promise<ReceiptScanOutput> {
  const todayIso = getDayKey(new Date());
  const catSig = categories.map((c) => c.id).join(',');
  const cacheKey = `receipt_${hashAiInput(`${catSig}|${base64.slice(0, 2048)}|${base64.length}`)}`;

  const imagePart: InlineDataPart = {
    type: 'inlineData',
    inlineData: {
      data: base64,
      mimeType,
    },
  };

  const parsed = await generateStructuredJson({
    cacheKey,
    systemInstruction: buildReceiptSystemPrompt(categories, todayIso),
    responseSchema: buildReceiptGeminiSchema(),
    parts: [imagePart, 'Extract receipt merchant, date, total, tax, line items, and category.'],
    validator: ReceiptScanOutputSchema,
  });

  const validIds = new Set(categories.map((c) => c.id));
  const fallbackId = categories.find((c) => c.id === 'other')?.id ?? categories[0]?.id ?? 'other';
  const learnedCategoryId = await lookupMerchantCategory(parsed.merchant, categories);

  const safeCategoryId = learnedCategoryId
    ? learnedCategoryId
    : validIds.has(parsed.suggestedCategoryId)
      ? parsed.suggestedCategoryId
      : fallbackId;

  return {
    ...parsed,
    suggestedCategoryId: safeCategoryId,
    learnedFromMemory: Boolean(learnedCategoryId),
  };
}
