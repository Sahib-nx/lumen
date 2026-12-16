import { loadExistingTrackedItems } from '@/features/items/api';
import {
  isDiscountOrTaxLine,
  normalizeItemDisplayName,
  normalizeItemUnitAndQuantity,
} from '@/features/items/itemMath';
import {
  buildReceiptGeminiSchema,
  generateStructuredJson,
  hashAiInput,
  lookupMerchantCategory,
  ReceiptScanOutputSchema,
  type GeminiRestPart,
  type ReceiptLineItem,
  type ReceiptScanOutput,
} from '@/lib/ai';
import { getDayKey } from '@/lib/utils/date';
import type { Category, TrackedItem } from '@/types/finance';

function buildReceiptSystemPrompt(
  categories: readonly Category[],
  todayIso: string,
  existingItems: readonly Pick<TrackedItem, 'displayName' | 'unit'>[]
): string {
  const catList = categories.map((c) => `- "${c.id}": ${c.name} ${c.emoji}`).join('\n');
  const existingItemLines =
    existingItems.length > 0
      ? [
          'Existing tracked items (reuse exact displayName and matching unit when it is the same product):',
          ...existingItems.slice(0, 60).map((item) => `- "${item.displayName}" (unit: ${item.unit})`),
        ]
      : ['No existing tracked items yet. Use concise normal product names (e.g. "Milk", "Eggs", "Basmati Rice").'];

  return [
    'You are Lumen Receipt OCR. Extract structured transaction details from this receipt photo.',
    `Fallback date if missing or illegible: ${todayIso}. Output dateIso strictly as YYYY-MM-DD.`,
    'Extract totalMajor as the final paid total, taxMajor as tax (0 if not shown), and itemized lineItems.',
    'For each lineItem provide:',
    '- name: raw label on the receipt',
    '- normalizedName: short normal product name matching an existing tracked item name when it is the same product',
    '- quantity: positive numeric quantity (e.g. 500 for 500 ml, 2 for 2 pcs)',
    '- unit: unit such as "g", "kg", "ml", "L", "pcs", "pack"',
    '- isDiscountOrTax: true for tax, GST, CGST, SGST, VAT, discounts, coupons, promo savings, round-off, or subtotal lines; false for actual purchased items',
    '- amountMajor: positive line total amount paid for that line',
    ...existingItemLines,
    'Choose suggestedCategoryId strictly from:',
    catList,
    'Keep merchant concise (e.g. "Third Wave Coffee", "DMart"). Keep note under 120 chars.',
  ].join('\n');
}

function normalizeExtractedLineItems(rawItems: readonly ReceiptLineItem[]): ReceiptLineItem[] {
  const cleaned: ReceiptLineItem[] = [];
  for (const item of rawItems) {
    if (isDiscountOrTaxLine(item)) {
      continue;
    }
    const normalized = normalizeItemUnitAndQuantity(item.unit, item.quantity);
    const displayName = normalizeItemDisplayName(item.normalizedName || item.name);
    if (!displayName) {
      continue;
    }
    cleaned.push({
      name: item.name.trim(),
      normalizedName: displayName,
      quantity: normalized.quantity,
      unit: normalized.unit,
      isDiscountOrTax: false,
      amountMajor: item.amountMajor,
    });
  }
  return cleaned;
}

export async function analyzeReceiptImage(
  base64: string,
  mimeType: 'image/jpeg' | 'image/png',
  categories: readonly Category[]
): Promise<ReceiptScanOutput> {
  const todayIso = getDayKey(new Date());
  const existingItems = await loadExistingTrackedItems().catch(() => []);
  const catSig = categories.map((c) => c.id).join(',');
  const itemsSig = existingItems.map((i) => `${i.displayName}:${i.unit}`).join(',');
  const cacheKey = `receipt_${hashAiInput(`${catSig}|${itemsSig}|${base64.slice(0, 2048)}|${base64.length}`)}`;

  const imagePart: GeminiRestPart = {
    inlineData: {
      data: base64,
      mimeType,
    },
  };

  const parsed = await generateStructuredJson({
    cacheKey,
    systemInstruction: buildReceiptSystemPrompt(categories, todayIso, existingItems),
    responseSchema: buildReceiptGeminiSchema(),
    parts: [imagePart, 'Extract receipt merchant, date, total, tax, normalized line items, and category.'],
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
    lineItems: normalizeExtractedLineItems(parsed.lineItems),
    suggestedCategoryId: safeCategoryId,
    learnedFromMemory: Boolean(learnedCategoryId),
  };
}
