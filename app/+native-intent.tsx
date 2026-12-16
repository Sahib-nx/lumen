export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (path.includes('dataUrl=')) {
      return '/';
    }
  } catch {
    // Fallback to original path
  }
  return path;
}
