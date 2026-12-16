import { compressReceiptImage } from '@/features/scan/imageCompression';
import {
  buildPaymentScreenshotGeminiSchema,
  generateStructuredJson,
  hashAiInput,
  lookupMerchantCategory,
  PaymentScreenshotOutputSchema,
  type GeminiRestPart,
  type PaymentScreenshotOutput,
} from '@/lib/ai';
import { getDayKey } from '@/lib/utils/date';
import type { Category } from '@/types/finance';

function buildPaymentScreenshotPrompt(categories: readonly Category[], todayIso: string): string {
  const catList = categories.map((c) => `- "${c.id}": ${c.name} ${c.emoji}`).join('\n');
  return [
    'You are Lumen Payment Screenshot Reader. Analyze this shared mobile screenshot.',
    'Determine if it is a payment confirmation screen (e.g. GPay, PhonePe, Paytm, BHIM, UPI, bank transfer).',
    'Set isPayment=false and status="unknown" if it is NOT a payment screenshot.',
    'Set status="success" ONLY if payment clearly succeeded ("Paid", "Completed", "Successful", "Received"); otherwise set "failed", "pending", or "unknown".',
    'Set direction="received" if money came in ("Received from", "Credited"); otherwise "paid" for outgoing payments.',
    `Extract amount in major currency units (e.g. 240.50). Extract payee/merchant name, UPI reference/UTR number as upiRef (empty string if absent), and date as YYYY-MM-DDTHH:mm (or YYYY-MM-DD, fallback ${todayIso}).`,
    'Choose category strictly from:',
    catList,
  ].join('\n');
}

export function parsePaymentScreenshotDate(rawDate: string, fallback: Date = new Date()): Date {
  const trimmed = rawDate.trim();
  const fullMatch = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(trimmed);
  if (fullMatch) {
    return new Date(
      Number(fullMatch[1]),
      Number(fullMatch[2]) - 1,
      Number(fullMatch[3]),
      Number(fullMatch[4]),
      Number(fullMatch[5]),
      0,
      0
    );
  }
  const dayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dayMatch) {
    return new Date(
      Number(dayMatch[1]),
      Number(dayMatch[2]) - 1,
      Number(dayMatch[3]),
      fallback.getHours(),
      fallback.getMinutes(),
      0,
      0
    );
  }
  return fallback;
}

export function describeRejectedPaymentScreenshot(parsed: PaymentScreenshotOutput): string {
  if (!parsed.isPayment) {
    return 'This image does not look like a UPI or bank payment screenshot, so nothing was logged.';
  }
  if (parsed.status === 'failed') {
    return 'This payment failed. Only successful payments are prepared for logging.';
  }
  if (parsed.status === 'pending') {
    return 'This payment is still pending. Check back once it succeeds before logging it.';
  }
  if (parsed.status !== 'success') {
    return 'Lumen could not confirm whether this payment succeeded, so nothing was logged.';
  }
  return 'Could not detect a valid payment amount in this screenshot.';
}

/**
 * Compresses the shared image temporarily, calls Gemini JSON extraction,
 * deletes the compressed copy immediately, and resolves merchantMemory category.
 */
export async function analyzeSharedPaymentScreenshot(
  sourceUri: string,
  categories: readonly Category[]
): Promise<PaymentScreenshotOutput> {
  const compressed = await compressReceiptImage(sourceUri);
  try {
    const todayIso = getDayKey(new Date());
    const catSig = categories.map((c) => c.id).join(',');
    const cacheKey = `upi_shot_${hashAiInput(
      `${catSig}|${compressed.base64.slice(0, 2048)}|${compressed.base64.length}`
    )}`;

    const imagePart: GeminiRestPart = {
      inlineData: {
        data: compressed.base64,
        mimeType: compressed.mimeType,
      },
    };

    const parsed = await generateStructuredJson({
      cacheKey,
      systemInstruction: buildPaymentScreenshotPrompt(categories, todayIso),
      responseSchema: buildPaymentScreenshotGeminiSchema(),
      parts: [imagePart, 'Extract payment verification status, direction, amount, payee, date, upiRef, and category.'],
      validator: PaymentScreenshotOutputSchema,
    });

    const validIds = new Set(categories.map((c) => c.id));
    const fallbackId =
      parsed.direction === 'received'
        ? (categories.find((c) => c.id === 'income')?.id ?? categories[0]?.id ?? 'other')
        : (categories.find((c) => c.id === 'other')?.id ?? categories[0]?.id ?? 'other');

    const learnedCategoryId = parsed.payee.trim()
      ? await lookupMerchantCategory(parsed.payee, categories)
      : null;

    const safeCategory = learnedCategoryId
      ? learnedCategoryId
      : validIds.has(parsed.category)
        ? parsed.category
        : fallbackId;

    return {
      ...parsed,
      category: safeCategory,
      learnedFromMemory: Boolean(learnedCategoryId),
    };
  } finally {
    compressed.cleanup();
  }
}
