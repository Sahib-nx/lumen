import { create } from 'zustand';

export type ToastVariant = 'info' | 'success' | 'warning' | 'danger';

export interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
  actionLabel?: string;
  onAction?: () => void;
  durationMs: number;
}

export interface ShowToastOptions {
  message: string;
  variant?: ToastVariant;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

interface ToastStoreState {
  current: ToastItem | null;
  show: (options: ShowToastOptions) => void;
  dismiss: () => void;
}

let counter = 0;

export const useToastStore = create<ToastStoreState>((set) => ({
  current: null,
  show: ({ message, variant = 'info', actionLabel, onAction, durationMs = 3600 }) => {
    counter += 1;
    set({
      current: {
        id: `toast-${counter}`,
        message,
        variant,
        actionLabel,
        onAction,
        durationMs,
      },
    });
  },
  dismiss: () => set({ current: null }),
}));

export function showToast(options: ShowToastOptions): void {
  useToastStore.getState().show(options);
}
