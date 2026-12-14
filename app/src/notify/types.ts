export interface PlannedNotification {
  /** Stable key, e.g. "<taskId>:start". */
  key: string;
  taskId: string;
  /** When to fire, ms since epoch. */
  at: number;
  title: string;
  body: string;
}

export type PermissionState = 'granted' | 'denied' | 'undetermined' | 'unsupported';
