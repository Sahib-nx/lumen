import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';

export const TABLET_BREAKPOINT_DP = 600;

export type BreakpointSize = 'phone' | 'tablet';

export interface BreakpointInfo {
  width: number;
  height: number;
  breakpoint: BreakpointSize;
  isPhone: boolean;
  isTablet: boolean;
  isLandscape: boolean;
}

/**
 * Pure helper to compute responsive breakpoint metadata from window dimensions.
 */
export function resolveBreakpoint(width: number, height: number): BreakpointInfo {
  const isTablet = width >= TABLET_BREAKPOINT_DP;
  return {
    width,
    height,
    breakpoint: isTablet ? 'tablet' : 'phone',
    isPhone: !isTablet,
    isTablet,
    isLandscape: width > height,
  };
}

/**
 * Reactive responsive breakpoint hook supporting phone/tablet and portrait/landscape.
 */
export function useBreakpoint(): BreakpointInfo {
  const { width, height } = useWindowDimensions();
  return useMemo(() => resolveBreakpoint(width, height), [width, height]);
}
