import React from 'react';

import {
  buildCoachSystemInstruction,
  COACH_GREETING_BASE,
  DEFAULT_COACH_GREETING,
  getCoachGreeting,
} from '@/features/coach/coachApi';
import { CoachMessageRow } from '@/features/coach/CoachMessageRow';
import { MarkdownMessage } from '@/features/coach/MarkdownMessage';
import { ThemeProvider, useThemeStore } from '@/theme';

jest.mock('@/components', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactActual = require('react') as typeof import('react');
  return {
    PressableScale: ({ children, ...rest }: Record<string, unknown>) =>
      ReactActual.createElement('button', rest, children as React.ReactNode),
  };
});

jest.mock('react-native-reanimated', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactActual = require('react') as typeof import('react');
  const View = ({ children }: { children?: React.ReactNode }) =>
    ReactActual.createElement('div', null, children);
  const Text = ({ children }: { children?: React.ReactNode }) =>
    ReactActual.createElement('span', null, children);
  return {
    __esModule: true,
    default: {
      View,
      Text,
      createAnimatedComponent: (Comp: unknown) => Comp,
    },
    useAnimatedStyle: () => ({}),
    useAnimatedProps: () => ({}),
    useReducedMotion: () => true,
    useSharedValue: (v: unknown) => ({ value: v }),
    withTiming: (v: unknown) => v,
    withSpring: (v: unknown) => v,
    withSequence: (...args: unknown[]) => args[0],
    withRepeat: (v: unknown) => v,
    cancelAnimation: jest.fn(),
    createAnimatedComponent: (Comp: unknown) => Comp,
    FadeInDown: { delay: () => ({ springify: () => ({}) }), duration: () => ({}) },
    FadeOutUp: { duration: () => ({}) },
  };
});

jest.mock('lucide-react-native', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactActual = require('react') as typeof import('react');
  return new Proxy(
    {},
    {
      get: (_target, prop) =>
        function MockIcon() {
          return ReactActual.createElement('span', { 'data-icon': String(prop) });
        },
    }
  );
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (el: React.ReactElement) => string;
};

describe('Coach greeting and chat rendering', () => {
  it('uses the required Assalamualaikum greeting without Namaste Sahib', () => {
    expect(DEFAULT_COACH_GREETING).toBe(
      'Assalamualaikum warahmatullahi wabarakatuh, Sahib.'
    );
    expect(getCoachGreeting('Sahib')).toBe(
      'Assalamualaikum warahmatullahi wabarakatuh, Sahib.'
    );
    expect(getCoachGreeting('Friend')).toBe(
      'Assalamualaikum warahmatullahi wabarakatuh, Sahib.'
    );
    expect(getCoachGreeting(null)).toBe(
      'Assalamualaikum warahmatullahi wabarakatuh, Sahib.'
    );
    expect(getCoachGreeting('Aarav')).toBe(
      `${COACH_GREETING_BASE}, Aarav.`
    );
  });

  it('instructs Gemini to greet only on first turn and never repeat or use Namaste', () => {
    const baseContext = {
      userName: 'Sahib',
      currencyCode: 'INR',
      currencySymbol: '₹',
      currentMonth: '2026-12',
      daysLeftInMonth: 13,
      monthlyIncomeGoal: 50000,
      months: [],
      budgets: [],
      goals: [],
      topMerchants: [],
    };

    const firstTurnSystem = buildCoachSystemInstruction(baseContext, true);
    expect(firstTurnSystem).toContain('Assalamualaikum warahmatullahi wabarakatuh, Sahib.');
    expect(firstTurnSystem).toContain('Never say "Namaste"');
    expect(firstTurnSystem).not.toContain('under 160 words');

    const followUpSystem = buildCoachSystemInstruction(baseContext, false);
    expect(followUpSystem).toContain('Do NOT repeat any greeting');
  });

  it('renders long multi-paragraph markdown responses completely without clipping or flex:1 collapse in light & dark mode', () => {
    const longMarkdown = [
      '# 30-Day Recovery Plan',
      '',
      'Here is a detailed breakdown of your 30-day cycle so nothing gets cut off at the bottom:',
      '',
      '1. **Daily Allowance**: Keep daily spending within `₹166.67` for the remaining 12 days.',
      '2. **Food & Dining**: Cut delivery orders to twice a week to recover ₹1,400.',
      '- Pack lunch on weekdays',
      '- Use `UPI` budget check before ordering',
      '',
      'FINAL_PARAGRAPH_MARKER_VISIBLE_AT_END',
    ].join('\n');

    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const html = renderToStaticMarkup(
        React.createElement(
          ThemeProvider,
          null,
          React.createElement(CoachMessageRow, {
            message: {
              id: 'c1',
              role: 'coach',
              text: longMarkdown,
              createdAtIso: '2026-12-18T09:00:00Z',
            },
          })
        )
      );

      expect(html).toContain('30-Day Recovery Plan');
      expect(html).toContain('Daily Allowance');
      expect(html).toContain('Pack lunch on weekdays');
      expect(html).toContain('FINAL_PARAGRAPH_MARKER_VISIBLE_AT_END');

      // Verify paragraph Text nodes in MarkdownMessage do NOT have flex: 1 (which causes vertical clipping in RN column Views)
      const paraHtml = renderToStaticMarkup(
        React.createElement(
          ThemeProvider,
          null,
          React.createElement(MarkdownMessage, { text: 'Paragraph one' })
        )
      );
      expect(paraHtml).not.toContain('"flex":1');

      // Verify rendering in both light and dark modes
      for (const mode of ['light', 'dark'] as const) {
        useThemeStore.getState().setMode(mode);
        const themedHtml = renderToStaticMarkup(
          React.createElement(
            ThemeProvider,
            null,
            React.createElement(CoachMessageRow, {
              message: {
                id: `c_${mode}`,
                role: 'coach',
                text: '**Carryover**: ₹33.34 available today.',
                createdAtIso: '2026-12-18T09:00:00Z',
              },
            })
          )
        );
        expect(themedHtml).toContain('Carryover');
        expect(themedHtml).toContain('₹33.34 available today.');
      }
    } finally {
      consoleSpy.mockRestore();
    }
  });
});
