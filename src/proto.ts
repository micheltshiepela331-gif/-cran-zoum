/** Le langage commun entre le téléphone et la tablette (porté de Proto.java). */
export const Proto = {
  PORT: 8765,
  MAGIC: 'LUSHI-ECRAN-1',

  // Messages envoyés par la tablette au téléphone
  GESTURE: 1,
  GLOBAL: 2,
  TEXT: 3,
  BACKSPACE: 4,
  ENTER: 5,
  DOWN: 6,
  MOVE: 7,
  UP: 8,

  // Actions globales Android (AccessibilityService.GLOBAL_ACTION_*)
  BACK: 1,
  HOME: 2,
  RECENTS: 3,
  NOTIFICATIONS: 4,
} as const;

export type RemoteCommand =
  | { type: 'pointer'; action: typeof Proto.DOWN | typeof Proto.MOVE | typeof Proto.UP; x: number; y: number }
  | { type: 'global'; action: number }
  | { type: 'text'; text: string }
  | { type: 'backspace' }
  | { type: 'enter' };
