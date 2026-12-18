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
export { generateStructuredJson, streamAiText, testGeminiApiKey, testSavedGeminiKey } from './client';
export {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_OPTIONS,
  getSelectedGeminiModel,
  resetSelectedGeminiModel,
  setSelectedGeminiModel,
} from './config';
export {
  acknowledgeGeminiPrivacy,
  GEMINI_API_TERMS_URL,
  GEMINI_PRIVACY_NOTICE_TEXT,
  getGeminiApiKey,
  hydrateGeminiKeyStatus,
  maskGeminiApiKey,
  removeGeminiApiKey,
  resetGeminiPrivacyAck,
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
  buildNaturalAiCommandGeminiSchema,
  buildPaymentScreenshotGeminiSchema,
  buildReceiptGeminiSchema,
  MagicLogOutputSchema,
  NaturalAiCommandSchema,
  PaymentScreenshotOutputSchema,
  ReceiptLineItemSchema,
  ReceiptScanOutputSchema,
  type GeminiSchemaNode,
  type NaturalAiCommandOutput,
} from './schemas';
export {
  AiServiceError,
  type AiErrorKind,
  type AiExtractedExpense,
  type GeminiRestPart,
  type MagicLogOutput,
  type PaymentScreenshotDirection,
  type PaymentScreenshotOutput,
  type PaymentScreenshotStatus,
  type QueuedAiLogEntry,
  type ReceiptLineItem,
  type ReceiptScanOutput,
} from './types';
