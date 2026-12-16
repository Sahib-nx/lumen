export {
  checkAndRecordAiRateLimit,
  getCachedAiValue,
  hashAiInput,
  isQuotaError,
  mapToAiServiceError,
  QUOTA_FRIENDLY_MESSAGE,
  resetAiRateLimit,
  setCachedAiValue,
} from './cacheAndQuota';
export { generateStructuredJson, startAiTextStream } from './client';
export {
  getLocalMerchantMap,
  lookupMerchantCategory,
  matchKnownMerchantInText,
  saveMerchantCategory,
  syncMerchantMemoryCache,
} from './merchantMemory';
export { flushAiOfflineQueue, useAiQueueStore } from './offlineQueue';
export {
  AiExtractedExpenseSchema,
  buildMagicLogGeminiSchema,
  buildReceiptGeminiSchema,
  MagicLogOutputSchema,
  ReceiptLineItemSchema,
  ReceiptScanOutputSchema,
} from './schemas';
export {
  AiServiceError,
  type AiErrorKind,
  type AiExtractedExpense,
  type MagicLogOutput,
  type QueuedAiLogEntry,
  type ReceiptLineItem,
  type ReceiptScanOutput,
} from './types';
