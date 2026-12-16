export interface SemanticVersionParts {
  major: number;
  minor: number;
  patch: number;
}

export declare function parseSemanticVersion(version: string): SemanticVersionParts;
export declare function calculateAndroidVersionCode(version: string): number;
