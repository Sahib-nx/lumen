export {
  checkAndRecordAiRateLimit,
  getCachedAiValue,
  hashAiInput,
  INVALID_KEY_MESSAGE,
  isNonRetryableAiError,
  isQuotaError,
  mapToAiServiceError,
  MISSING_KEY_MESSAGE,
  QUOTA_FRIENDLY_MESSAGE,
  resetAiRateLimit,
  setCachedAiValue,
} from './cacheAndQuota';
export { generateStructuredJson, streamAiText, testGeminiApiKey } from './client';
export {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_OPTIONS,
  getSelectedGeminiModel,
  resetSelectedGeminiModel,
  setSelectedGeminiModel,
} from './config';
export {
  getGeminiApiKey,
  hydrateGeminiKeyStatus,
  maskGeminiApiKey,
  removeGeminiApiKey,
  saveGeminiApiKey,
  useGeminiKeyStore,
} from './keyStore';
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
  type GeminiSchemaNode,
} from './schemas';
export {
  AiServiceError,
  type AiErrorKind,
  type AiExtractedExpense,
  type GeminiRestPart,
  type MagicLogOutput,
  type QueuedAiLogEntry,
  type ReceiptLineItem,
  type ReceiptScanOutput,
} from './types';
