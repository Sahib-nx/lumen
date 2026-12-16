import { createContext, useContext, type ComponentRef, type RefObject } from 'react';
import type { View } from 'react-native';

export type BlurTargetRef = RefObject<ComponentRef<typeof View> | null> | null;

const BlurTargetContext = createContext<BlurTargetRef>(null);

export const BlurTargetProvider = BlurTargetContext.Provider;

export function useBlurTarget(): BlurTargetRef {
  return useContext(BlurTargetContext);
}
