export interface ManifestChunk {
  file: string;
  src?: string;
  name?: string;
  isEntry?: boolean;
  isDynamicEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
  css?: string[];
}
export type Manifest = Record<string, ManifestChunk>;
export const LANDING_SRC: string;
export function reachableFromEntries(manifest: Manifest): Set<string>;
export function checkManifest(manifest: Manifest): string[];
