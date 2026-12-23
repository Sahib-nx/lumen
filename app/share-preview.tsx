import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useShareIntentContext } from 'expo-share-intent';
import {
  AlertTriangle,
  CloudOff,
  KeyRound,
  Landmark,
  PenLine,
  RefreshCw,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react-native';

import {
  AppButton,
  type AppButtonState,
  Card,
  Chip,
  EmptyState,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  PressableScale,
  TextField,
} from '@/components';
import { GeminiPrivacyNoticeCard } from '@/features/ai-setup/GeminiPrivacyNoticeCard';
import { useCategories } from '@/features/categories/api';
import { useProfile } from '@/features/profile/api';
import {
  checkPotentialDuplicatePayment,
  type DuplicateCheckMatch,
} from '@/features/share/duplicateCheck';
import {
  analyzeSharedPaymentScreenshot,
  describeRejectedPaymentScreenshot,
  parsePaymentScreenshotDate,
} from '@/features/share/paymentScreenshotApi';
import {
  deleteTempSharedFile,
  usePendingShareStore,
} from '@/features/share/shareStore';
import { addTransaction } from '@/features/transactions/api';
import { QuickAddSheet } from '@/features/transactions/QuickAddSheet';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import {
  AiServiceError,
  mapToAiServiceError,
  saveMerchantCategory,
  useGeminiKeyStore,
  type PaymentScreenshotOutput,
} from '@/lib/ai';
import { hapticError, hapticLight, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import {
  formatCurrencyAmount,
  getDayKey,
  toMinorUnits,
} from '@/lib/utils/date';
import { useTheme } from '@/theme';
import {
  CURRENCY_MAP,
  type AccountType,
  type TransactionType,
} from '@/types/finance';

function parseDateWithExistingTime(dateStr: string, baseDate: Date): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) {
    return baseDate;
  }
  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    baseDate.getHours(),
    baseDate.getMinutes(),
    0,
    0
  );
}

function SharePreviewContent() {
  const { theme } = useTheme();
  const router = useRouter();
  const { isTablet } = useBreakpoint();
  const netInfo = useNetInfo();
  const { resetShareIntent } = useShareIntentContext();

  const pendingImage = usePendingShareStore((state) => state.pendingImage);
  const queuedScreenshots = usePendingShareStore((state) => state.queuedScreenshots);
  const clearPendingImage = usePendingShareStore((state) => state.clearPendingImage);
  const enqueueScreenshot = usePendingShareStore((state) => state.enqueueScreenshot);
  const removeQueuedScreenshot = usePendingShareStore((state) => state.removeQueuedScreenshot);

  const hasKey = useGeminiKeyStore((state) => state.hasKey);
  const privacyAck = useGeminiKeyStore((state) => state.privacyAck);
  const { profile } = useProfile();
  const { categories } = useCategories();
  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];

  const isOffline =
    netInfo.isConnected === false || netInfo.isInternetReachable === false;

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [queuedOfflineNotice, setQueuedOfflineNotice] = useState(false);
  const [parsedResult, setParsedResult] = useState<PaymentScreenshotOutput | null>(null);

  // Editable draft fields (populated on successful payment detection)
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [account, setAccount] = useState<AccountType>('bank');
  const [payee, setPayee] = useState('');
  const [amountText, setAmountText] = useState('');
  const [dateText, setDateText] = useState(() => getDayKey(new Date()));
  const [baseDateObj, setBaseDateObj] = useState<Date>(() => new Date());
  const [upiRef, setUpiRef] = useState('');
  const [categoryId, setCategoryId] = useState('other');
  const [originalCategoryId, setOriginalCategoryId] = useState('other');
  const [note, setNote] = useState('');
  const [duplicateMatch, setDuplicateMatch] = useState<DuplicateCheckMatch | null>(null);
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false);
  const [saveState, setSaveState] = useState<AppButtonState>('idle');

  const analyzedUriRef = useRef<string | null>(null);

  const populateDraftFromParsed = useCallback((result: PaymentScreenshotOutput) => {
    const resolvedDate = parsePaymentScreenshotDate(result.date);
    setParsedResult(result);
    setTxType(result.direction === 'received' ? 'income' : 'expense');
    setAccount('bank');
    setPayee(result.payee.trim() || 'UPI Payment');
    setAmountText(result.amount > 0 ? String(result.amount) : '');
    setBaseDateObj(resolvedDate);
    setDateText(getDayKey(resolvedDate));
    setUpiRef(result.upiRef.trim());
    setCategoryId(result.category);
    setOriginalCategoryId(result.category);
    setNote('');
    setDuplicateMatch(null);
    setDuplicateAcknowledged(false);
    setSaveState('idle');
  }, []);

  const runAnalysis = useCallback(async () => {
    if (!pendingImage || categories.length === 0 || !hasKey || !privacyAck) {
      return;
    }

    const matchingQueue = queuedScreenshots.find(
      (q) => q.image.uri === pendingImage.uri && q.status === 'ready' && q.parsed
    );
    if (matchingQueue?.parsed) {
      setAnalysisError(null);
      setQueuedOfflineNotice(false);
      populateDraftFromParsed(matchingQueue.parsed);
      return;
    }

    if (isOffline) {
      enqueueScreenshot(pendingImage);
      setQueuedOfflineNotice(true);
      setAnalysisError(null);
      return;
    }

    setAnalyzing(true);
    setAnalysisError(null);
    setQueuedOfflineNotice(false);
    try {
      const extracted = await analyzeSharedPaymentScreenshot(pendingImage.uri, categories);
      populateDraftFromParsed(extracted);
    } catch (error: unknown) {
      const aiErr = error instanceof AiServiceError ? error : mapToAiServiceError(error);
      if (aiErr.kind === 'offline') {
        enqueueScreenshot(pendingImage);
        setQueuedOfflineNotice(true);
      } else {
        setAnalysisError(aiErr.message);
      }
    } finally {
      setAnalyzing(false);
    }
  }, [
    categories,
    enqueueScreenshot,
    hasKey,
    isOffline,
    pendingImage,
    populateDraftFromParsed,
    privacyAck,
    queuedScreenshots,
  ]);

  useEffect(() => {
    if (!pendingImage) {
      analyzedUriRef.current = null;
      return;
    }
    if (!hasKey || !privacyAck || categories.length === 0) {
      return;
    }
    const key = `${pendingImage.uri}|${isOffline ? 'off' : 'on'}`;
    if (analyzedUriRef.current === key) {
      return;
    }
    analyzedUriRef.current = key;
    void runAnalysis();
  }, [categories.length, hasKey, isOffline, pendingImage, privacyAck, runAnalysis]);

  // Run live duplicate check whenever editable fields change
  useEffect(() => {
    if (!parsedResult || !parsedResult.isPayment || parsedResult.status !== 'success') {
      return undefined;
    }
    const amountMinor = toMinorUnits(amountText, currency.minorMultiplier);
    if (amountMinor <= 0 || !payee.trim()) {
      return undefined;
    }
    const resolvedDate = parseDateWithExistingTime(dateText, baseDateObj);
    let cancelled = false;

    void checkPotentialDuplicatePayment({
      amountMinor,
      payee: payee.trim(),
      date: resolvedDate,
      upiRef: upiRef.trim() || undefined,
    }).then((match) => {
      if (!cancelled) {
        setDuplicateMatch(match);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [amountText, baseDateObj, currency.minorMultiplier, dateText, parsedResult, payee, upiRef]);

  const handleCancel = useCallback(() => {
    void hapticLight();
    if (pendingImage) {
      const q = queuedScreenshots.find((item) => item.image.uri === pendingImage.uri);
      if (q) {
        removeQueuedScreenshot(q.id, true);
      } else {
        deleteTempSharedFile(pendingImage.uri);
      }
    }
    clearPendingImage();
    resetShareIntent();
    router.replace('/(tabs)');
  }, [
    clearPendingImage,
    pendingImage,
    queuedScreenshots,
    removeQueuedScreenshot,
    resetShareIntent,
    router,
  ]);

  const handleKeepQueuedAndClose = useCallback(() => {
    void hapticLight();
    if (pendingImage) {
      enqueueScreenshot(pendingImage);
    }
    clearPendingImage();
    resetShareIntent();
    router.replace('/(tabs)');
  }, [clearPendingImage, enqueueScreenshot, pendingImage, resetShareIntent, router]);

  const handleSave = useCallback(async () => {
    const amountMinor = toMinorUnits(amountText, currency.minorMultiplier);
    const cleanPayee = payee.trim() || 'UPI Payment';
    if (amountMinor <= 0) {
      void hapticError();
      setSaveState('error');
      showToast({ message: 'Enter an amount greater than zero.', variant: 'danger' });
      return;
    }

    const resolvedDate = parseDateWithExistingTime(dateText, baseDateObj);
    const cleanUpiRef = upiRef.trim();

    if (!duplicateAcknowledged) {
      const freshMatch = await checkPotentialDuplicatePayment({
        amountMinor,
        payee: cleanPayee,
        date: resolvedDate,
        upiRef: cleanUpiRef || undefined,
      });
      if (freshMatch) {
        void hapticError();
        setDuplicateMatch(freshMatch);
        setDuplicateAcknowledged(true);
        showToast({
          message: 'Possible duplicate payment detected — review warning before saving.',
          variant: 'warning',
        });
        return;
      }
    }

    setSaveState('loading');
    if (categoryId !== originalCategoryId && cleanPayee) {
      saveMerchantCategory(cleanPayee, categoryId);
    }

    try {
      const { status } = await addTransaction({
        amount: amountMinor,
        type: txType,
        account,
        categoryId,
        merchant: cleanPayee,
        note: note.trim(),
        date: resolvedDate,
        source: 'receipt',
        upiRef: cleanUpiRef || undefined,
      });

      if (pendingImage) {
        const q = queuedScreenshots.find((item) => item.image.uri === pendingImage.uri);
        if (q) {
          removeQueuedScreenshot(q.id, true);
        } else {
          deleteTempSharedFile(pendingImage.uri);
        }
      }

      setSaveState('success');
      void hapticSuccess();
      showToast({
        message:
          status === 'queued'
            ? `Queued ${formatCurrencyAmount(amountMinor, currency.symbol, currency.minorMultiplier)} for ${cleanPayee} — will sync when online`
            : `Saved ${formatCurrencyAmount(amountMinor, currency.symbol, currency.minorMultiplier)} for ${cleanPayee}`,
        variant: status === 'queued' ? 'info' : 'success',
      });

      setTimeout(() => {
        clearPendingImage();
        resetShareIntent();
        router.replace('/(tabs)');
      }, 350);
    } catch (error: unknown) {
      setSaveState('error');
      void hapticError();
      showToast({
        message:
          error instanceof Error ? error.message : 'Could not save transaction. Please try again.',
        variant: 'danger',
      });
    }
  }, [
    account,
    amountText,
    baseDateObj,
    categoryId,
    clearPendingImage,
    currency.minorMultiplier,
    currency.symbol,
    dateText,
    duplicateAcknowledged,
    note,
    originalCategoryId,
    payee,
    pendingImage,
    queuedScreenshots,
    removeQueuedScreenshot,
    resetShareIntent,
    router,
    txType,
    upiRef,
  ]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (quickAddOpen) {
        return false;
      }
      if (queuedOfflineNotice) {
        handleKeepQueuedAndClose();
      } else {
        handleCancel();
      }
      return true;
    });
    return () => sub.remove();
  }, [handleCancel, handleKeepQueuedAndClose, quickAddOpen, queuedOfflineNotice]);

  const isSuccessPayment = Boolean(
    parsedResult &&
      parsedResult.isPayment &&
      parsedResult.status === 'success' &&
      parsedResult.amount > 0
  );

  return (
    <View style={styles.flex}>
      <GlassHeader
        leftAction={
          <PressableScale
            accessibilityLabel="Cancel shared image"
            onPress={handleCancel}
            style={styles.closeBtn}
          >
            <X size={20} color={theme.colors.textPrimary} strokeWidth={1.85} />
          </PressableScale>
        }
        subtitle="Shared payment screenshot"
        title="Payment Preview"
      />
      <OfflinePill />

      <ScrollView
        contentContainerStyle={[styles.scroll, isTablet ? styles.tabletScroll : undefined]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {!pendingImage ? (
          <Card>
            <EmptyState
              actionLabel="Back to Home"
              icon={<Sparkles size={22} color={theme.colors.primary} strokeWidth={1.75} />}
              message="No shared image is currently pending."
              onAction={() => router.replace('/(tabs)')}
            />
          </Card>
        ) : (
          <View style={[styles.layout, isTablet ? styles.tabletLayout : undefined]}>
            <View style={isTablet ? styles.imageColTablet : undefined}>
              <Card padded={false}>
                <View style={styles.imageFrame}>
                  <Image
                    accessibilityLabel="Shared image preview"
                    contentFit="contain"
                    source={{ uri: pendingImage.uri }}
                    style={styles.previewImage}
                  />
                </View>
                <View style={[styles.fileMeta, { borderTopColor: theme.colors.divider }]}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.fileName,
                      { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
                    ]}
                  >
                    {pendingImage.fileName || 'Shared screenshot'}
                  </Text>
                  <Text
                    style={[
                      styles.fileSub,
                      { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                    ]}
                  >
                    Image is never stored permanently
                  </Text>
                </View>
              </Card>
            </View>

            <View style={isTablet ? styles.actionsColTablet : undefined}>
              {!hasKey ? (
                <Card variant="ai">
                  <View style={styles.cardHeader}>
                    <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]}>
                      <Sparkles size={13} color="#14302E" strokeWidth={2} />
                    </View>
                    <Text
                      style={[
                        styles.cardTitle,
                        { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
                      ]}
                    >
                      No Gemini key connected
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.cardCopy,
                      { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                    ]}
                  >
                    Connect your free Gemini key to read this screenshot automatically, or enter it manually now.
                  </Text>
                  <View style={styles.btnStack}>
                    <AppButton
                      fullWidth
                      icon={<KeyRound size={16} color={theme.colors.onPrimary} strokeWidth={1.75} />}
                      label="Connect Gemini"
                      onPress={() => router.push('/connect-gemini')}
                      variant="primary"
                    />
                    <AppButton
                      fullWidth
                      icon={<PenLine size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
                      label="Manual Entry"
                      onPress={() => setQuickAddOpen(true)}
                      variant="secondary"
                    />
                    <AppButton fullWidth label="Cancel" onPress={handleCancel} variant="ghost" />
                  </View>
                </Card>
              ) : !privacyAck ? (
                <View style={styles.btnStack}>
                  <GeminiPrivacyNoticeCard title="Before reading payment screenshots" />
                  <AppButton fullWidth label="Cancel" onPress={handleCancel} variant="ghost" />
                </View>
              ) : queuedOfflineNotice ? (
                <Card>
                  <View style={styles.cardHeader}>
                    <CloudOff size={18} color={theme.colors.primary} strokeWidth={1.75} />
                    <Text
                      style={[
                        styles.cardTitle,
                        { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
                      ]}
                    >
                      Queued while offline
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.cardCopy,
                      { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                    ]}
                  >
                    You&apos;re offline — this screenshot is queued and will be analyzed once you&apos;re back online. Or enter it manually right now.
                  </Text>
                  <View style={styles.btnStack}>
                    <AppButton
                      fullWidth
                      label="Keep Queued & Close"
                      onPress={handleKeepQueuedAndClose}
                      variant="primary"
                    />
                    <AppButton
                      fullWidth
                      icon={<PenLine size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
                      label="Manual Entry"
                      onPress={() => setQuickAddOpen(true)}
                      variant="secondary"
                    />
                    <AppButton
                      fullWidth
                      label="Discard & Cancel"
                      onPress={handleCancel}
                      variant="ghost"
                    />
                  </View>
                </Card>
              ) : analyzing ? (
                <Card variant="ai">
                  <View style={styles.loadingBox}>
                    <ActivityIndicator color={theme.colors.primary} size="large" />
                    <Text
                      style={[
                        styles.cardTitle,
                        { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
                      ]}
                    >
                      Reading payment screenshot…
                    </Text>
                    <Text
                      style={[
                        styles.fileSub,
                        { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                      ]}
                    >
                      Checking status, payee, amount, and UPI reference
                    </Text>
                  </View>
                </Card>
              ) : analysisError ? (
                <Card>
                  <Text
                    style={[
                      styles.cardTitle,
                      { color: theme.colors.coral, fontFamily: theme.fontFamilies.uiBold, marginBottom: 6 },
                    ]}
                  >
                    Could not read screenshot
                  </Text>
                  <Text
                    style={[
                      styles.cardCopy,
                      { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                    ]}
                  >
                    {analysisError}
                  </Text>
                  <View style={styles.btnStack}>
                    <AppButton
                      fullWidth
                      icon={<RefreshCw size={16} color={theme.colors.onPrimary} strokeWidth={1.75} />}
                      label="Try Again"
                      onPress={() => void runAnalysis()}
                      variant="primary"
                    />
                    <AppButton
                      fullWidth
                      icon={<PenLine size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
                      label="Manual Entry"
                      onPress={() => setQuickAddOpen(true)}
                      variant="secondary"
                    />
                    <AppButton fullWidth label="Cancel" onPress={handleCancel} variant="ghost" />
                  </View>
                </Card>
              ) : parsedResult && !isSuccessPayment ? (
                <Card>
                  <View style={styles.cardHeader}>
                    <AlertTriangle size={18} color={theme.colors.coral} strokeWidth={1.85} />
                    <Text
                      style={[
                        styles.cardTitle,
                        { color: theme.colors.coral, fontFamily: theme.fontFamilies.uiBold },
                      ]}
                    >
                      {!parsedResult.isPayment
                        ? 'Not a payment screenshot'
                        : parsedResult.status === 'failed'
                          ? 'Payment failed'
                          : parsedResult.status === 'pending'
                            ? 'Payment pending'
                            : 'Payment not confirmed'}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.cardCopy,
                      { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                    ]}
                  >
                    {describeRejectedPaymentScreenshot(parsedResult)}
                  </Text>
                  <View style={styles.btnStack}>
                    <AppButton
                      fullWidth
                      icon={<PenLine size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
                      label="Manual Entry"
                      onPress={() => setQuickAddOpen(true)}
                      variant="secondary"
                    />
                    <AppButton fullWidth label="Cancel" onPress={handleCancel} variant="ghost" />
                  </View>
                </Card>
              ) : parsedResult && isSuccessPayment ? (
                <Card>
                  <View style={styles.cardHeader}>
                    <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]}>
                      <Sparkles size={13} color="#14302E" strokeWidth={2} />
                    </View>
                    <Text
                      style={[
                        styles.cardTitle,
                        { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
                      ]}
                    >
                      Review &amp; Save ({Math.round(parsedResult.confidence * 100)}% match)
                      {parsedResult.learnedFromMemory ? ' · Remembered' : ''}
                    </Text>
                  </View>

                  {duplicateMatch ? (
                    <View
                      style={[
                        styles.dupBanner,
                        {
                          backgroundColor: theme.colors.coralSoft,
                          borderColor: theme.colors.coral,
                        },
                      ]}
                    >
                      <AlertTriangle size={16} color={theme.colors.coral} strokeWidth={1.85} />
                      <Text
                        style={[
                          styles.dupText,
                          { color: theme.colors.coral, fontFamily: theme.fontFamilies.uiSemiBold },
                        ]}
                      >
                        {duplicateMatch.reason === 'upiRef'
                          ? `Duplicate warning: UPI ref "${duplicateMatch.existingTx.upiRef}" is already logged.`
                          : `Duplicate warning: a ${formatCurrencyAmount(
                              duplicateMatch.existingTx.amount,
                              currency.symbol,
                              currency.minorMultiplier
                            )} payment to ${duplicateMatch.existingTx.merchant} within 10 minutes already exists.`}
                      </Text>
                    </View>
                  ) : null}

                  <View style={styles.editStack}>
                    <View style={styles.chipRow}>
                      <Chip
                        label="Expense"
                        onPress={() => setTxType('expense')}
                        selected={txType === 'expense'}
                      />
                      <Chip
                        label="Income"
                        onPress={() => setTxType('income')}
                        selected={txType === 'income'}
                      />
                    </View>

                    <TextField label="Payee" onChangeText={setPayee} value={payee} />

                    <View style={styles.twoCol}>
                      <View style={styles.flex}>
                        <TextField
                          keyboardType="decimal-pad"
                          label={`Amount (${currency.symbol})`}
                          onChangeText={setAmountText}
                          value={amountText}
                        />
                      </View>
                      <View style={styles.flex}>
                        <TextField
                          label="Date (YYYY-MM-DD)"
                          onChangeText={setDateText}
                          value={dateText}
                        />
                      </View>
                    </View>

                    <View style={styles.section}>
                      <Text
                        style={[
                          styles.label,
                          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                        ]}
                      >
                        {txType === 'income' ? 'Received in' : 'Paid from'}
                      </Text>
                      <View style={styles.chipRow}>
                        <Chip
                          icon={<Landmark size={14} color={account === 'bank' ? theme.colors.primary : theme.colors.textSecondary} strokeWidth={1.75} />}
                          label="Bank"
                          onPress={() => setAccount('bank')}
                          selected={account === 'bank'}
                        />
                        <Chip
                          icon={<Wallet size={14} color={account === 'cash' ? theme.colors.primary : theme.colors.textSecondary} strokeWidth={1.75} />}
                          label="Cash"
                          onPress={() => setAccount('cash')}
                          selected={account === 'cash'}
                        />
                      </View>
                    </View>

                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.chipRow}
                    >
                      {categories.map((cat) => (
                        <Chip
                          key={cat.id}
                          emoji={cat.emoji}
                          label={cat.name}
                          onPress={() => setCategoryId(cat.id)}
                          selected={categoryId === cat.id}
                        />
                      ))}
                    </ScrollView>

                    <TextField
                      label="UPI Reference (optional)"
                      onChangeText={(txt) => {
                        setUpiRef(txt);
                        setDuplicateAcknowledged(false);
                      }}
                      placeholder="UTR / Transaction ID"
                      value={upiRef}
                    />

                    <TextField
                      label="Note (optional)"
                      onChangeText={setNote}
                      value={note}
                    />

                    <AppButton
                      fullWidth
                      label={duplicateMatch ? 'Save Anyway' : 'Save'}
                      onPress={() => void handleSave()}
                      onResetState={() => setSaveState('idle')}
                      state={saveState}
                      successLabel="Saved"
                      variant={duplicateMatch ? 'danger' : 'primary'}
                    />
                    <AppButton fullWidth label="Cancel" onPress={handleCancel} variant="ghost" />
                  </View>
                </Card>
              ) : null}
            </View>
          </View>
        )}
      </ScrollView>

      <QuickAddSheet
        categories={categories}
        currency={currency}
        onClose={() => setQuickAddOpen(false)}
        visible={quickAddOpen}
      />
    </View>
  );
}

export default function SharePreviewScreen() {
  return (
    <ErrorBoundary routeName="SharePreview">
      <SharePreviewContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: 16, gap: 14, paddingBottom: 40 },
  tabletScroll: { maxWidth: 1020, width: '100%', alignSelf: 'center', paddingHorizontal: 28 },
  layout: { gap: 14 },
  tabletLayout: { flexDirection: 'row', alignItems: 'flex-start' },
  imageColTablet: { flex: 1 },
  actionsColTablet: { flex: 1.2 },
  imageFrame: { padding: 12, alignItems: 'center', justifyContent: 'center' },
  previewImage: { width: '100%', height: 280, borderRadius: 12 },
  fileMeta: { borderTopWidth: 1, paddingHorizontal: 14, paddingVertical: 10, gap: 2 },
  fileName: { fontSize: 14 },
  fileSub: { fontSize: 12 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  aiDot: { width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 15, flex: 1 },
  cardCopy: { fontSize: 13, lineHeight: 19, marginBottom: 14 },
  btnStack: { gap: 10 },
  loadingBox: { alignItems: 'center', paddingVertical: 22, gap: 10 },
  dupBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  dupText: { fontSize: 12, flex: 1, lineHeight: 17 },
  editStack: { gap: 12 },
  chipRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  twoCol: { flexDirection: 'row', gap: 10 },
  section: { gap: 6 },
  label: { fontSize: 12 },
});
