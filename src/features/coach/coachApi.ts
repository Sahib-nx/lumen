import { mapToAiServiceError, streamAiText } from '@/lib/ai';

import type { CompactCoachContext } from './coachContext';
import type { CoachMessage } from './coachStore';

export const COACH_GREETING_BASE = 'Assalamualaikum warahmatullahi wabarakatuh';
export const DEFAULT_COACH_GREETING = `${COACH_GREETING_BASE}, Sahib.`;

export function getCoachGreeting(userName?: string | null): string {
  const clean = userName?.trim();
  const displayName = !clean || clean === 'Friend' ? 'Sahib' : clean;
  return `${COACH_GREETING_BASE}, ${displayName}.`;
}

export const COACH_SUGGESTED_PROMPTS = [
  'Can I afford a ₹5,000 purchase?',
  'Where am I overspending?',
  'Make me a saving plan',
  'Compare this month to last month',
] as const;

export function buildCoachSystemInstruction(
  context: CompactCoachContext,
  isFirstTurn: boolean
): string {
  const resolvedName = context.userName === 'Friend' ? 'Sahib' : context.userName;
  const greetingRule = isFirstTurn
    ? `This is the start of the conversation. If you include a greeting, use "${COACH_GREETING_BASE}, ${resolvedName}." exactly once. Never say "Namaste" or other greetings.`
    : `This is a continuing conversation. Do NOT repeat any greeting (such as "Assalamualaikum..." or "Namaste") — continue directly with your financial answer.`;

  return [
    `You are Luma Coach, a warm, honest, practical personal-finance coach talking to ${resolvedName}.`,
    greetingRule,
    `Always cite the user's real numbers in ${context.currencySymbol} (${context.currencyCode}), including their fixed 30-day daily allowance and carryover when relevant.`,
    'Every answer must combine (1) a specific observation using the user numbers, (2) why it matters, and (3) concrete next actions.',
    'Write complete, helpful, well-structured responses using clean markdown headings, bullets, and bold highlights. Never cut off mid-thought.',
    'User financial snapshot JSON (all monetary numbers are in major currency units):',
    JSON.stringify(context),
  ].join('\n');
}

export async function streamCoachReply(params: {
  userQuestion: string;
  recentMessages: readonly CoachMessage[];
  context: CompactCoachContext;
  onChunk: (accumulatedText: string) => void;
}): Promise<string> {
  const validHistory = params.recentMessages
    .slice(-8)
    .filter((m) => !m.errorMessage && m.text.trim().length > 0);
  const historyLines = validHistory.map(
    (m) => `${m.role === 'user' ? 'User' : 'Coach'}: ${m.text.trim()}`
  );

  const prompt = [
    ...(historyLines.length > 0 ? ['Recent conversation:', ...historyLines, ''] : []),
    `User question: ${params.userQuestion}`,
  ].join('\n');

  try {
    return await streamAiText({
      systemInstruction: buildCoachSystemInstruction(
        params.context,
        validHistory.length === 0
      ),
      prompt,
      onChunk: params.onChunk,
    });
  } catch (error: unknown) {
    throw mapToAiServiceError(error);
  }
}
