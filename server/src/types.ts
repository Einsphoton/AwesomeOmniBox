import type { SourceInfo } from '../../shared/api';

export interface StoredSource extends SourceInfo {
  /** Absolute path of the cached spider script. */
  scriptPath: string;
}
