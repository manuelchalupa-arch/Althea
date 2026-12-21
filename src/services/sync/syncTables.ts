// P0-A — Registro CENTRAL de datos. Única fuente de verdad de qué se sincroniza.
// `sync.ts` debe importar SYNC_TABLES (sin listas duplicadas).
//
// HONESTIDAD P0-A: SYNC_TABLES = lo que HOY se sincroniza (no invento ampliación).
// PENDING_SYNC_TABLES = datos propios detectados que aún NO se sincronizan; NO
// se activan sin verificar Firestore Rules + idField + tests. Ver audit.md.

export type ResourceClass =
  'personal' | 'historical' | 'configuration' | 'derived' | 'cache' | 'shared';

export interface SyncResource {
  table: string;
  remoteCollection: string | null;
  classification: ResourceClass;
  requiresUid: boolean;
  appendOnly: boolean;
  deletions: 'sync' | 'none' | 'n/a';
  restore: boolean;
  idField: string;
  independent?: 'feedback' | 'routines-meta' | null;
}

export const SYNC_TABLES = [
  'sessions',
  'setLogs',
  'routineDays',
  'routineExercises',
  'recoveryChecks',
  'hydrationLogs',
  'hydrationBottleLogs',
  'hydrationBottles',
  'userProfile',
  'bodyMeasurements',
  'coachMemory',
  'weeklySequences',
  'trainingSessions',
  'exerciseRecords',
  'customExercises',
  'sessionExercises',
  'setRecords',
  'sessionEvents',
  'postWorkoutSurveys',
  'negativeSets',
  'exerciseObservations',
  'nutritionDiary',
  'nutritionAdherence',
  'customFoods',
  'decisionLog',
  'cycleVersions',
  'chatMessages',
  'chatConversations',
  'painLogs',
  'cfWods',
  'cfSchedule',
  'cfResults',
  'cfMarks',
  'activitySessions',
  'streakRestMarks',
  'recipeConfig',
] as const;

export type SyncTable = (typeof SYNC_TABLES)[number];

/** Datos propios detectados que aún no se sincronizan. NO activados aquí. */
export const PENDING_SYNC_TABLES = [
  'routineStore',
  'routines', // rutinas: routineStore sí va a meta/routines; revisar duplicidad
  'sessionOverrides',
  'sessionChanges',
  'sessionObservations',
  'exerciseState',
  'onboardingDrafts',
  'notifConfigs',
  'unifiedNotifConfigs',
  'requiredActionStates',
] as const;

const APPEND_ONLY = new Set([
  'sessions',
  'setLogs',
  'trainingSessions',
  'sessionExercises',
  'setRecords',
  'sessionEvents',
  'postWorkoutSurveys',
  'negativeSets',
  'exerciseObservations',
  'exerciseRecords',
  'nutritionDiary',
  'nutritionAdherence',
  'hydrationLogs',
  'hydrationBottleLogs',
  'bodyMeasurements',
  'chatMessages',
  'chatConversations',
  'coachMemory',
  'decisionLog',
  'painLogs',
  'customExercises',
  'cycleVersions',
  'cfResults',
  'cfMarks',
  'activitySessions',
  'streakRestMarks',
]);

export function idFieldFor(table: string): string {
  switch (table) {
    case 'setRecords':
      return 'setRecordId';
    case 'sessionExercises':
      return 'sessionExerciseId';
    case 'sessionEvents':
      return 'eventId';
    case 'postWorkoutSurveys':
      return 'surveyId';
    case 'negativeSets':
      return 'negativeSetId';
    case 'exerciseObservations':
      return 'observationId';
    case 'sessionOverrides':
      return 'date';
    case 'recipeConfig':
      return 'key';
    default:
      return 'id';
  }
}

export const RESOURCE_REGISTRY: SyncResource[] = [
  ...SYNC_TABLES.map(t => ({
    table: t as string,
    remoteCollection: t as string,
    classification: (t === 'recoveryChecks' ||
    t === 'hydrationLogs' ||
    t === 'nutritionDiary' ||
    t === 'nutritionAdherence' ||
    t === 'setRecords' ||
    t === 'trainingSessions' ||
    t === 'sessionExercises' ||
    t === 'sessionEvents' ||
    t === 'setLogs' ||
    t === 'sessions' ||
    t === 'painLogs' ||
    t === 'bodyMeasurements' ||
    t === 'cfResults' ||
    t === 'cfMarks' ||
    t === 'postWorkoutSurveys' ||
    t === 'negativeSets' ||
    t === 'exerciseObservations' ||
    t === 'exerciseRecords'
      ? 'historical'
      : 'personal') as ResourceClass,
    requiresUid: true,
    appendOnly: APPEND_ONLY.has(t as string),
    deletions: (t === 'streakRestMarks' ? 'none' : 'sync') as 'sync' | 'none',
    restore: true,
    idField: idFieldFor(t as string),
  })),
  {
    table: 'routineStore',
    remoteCollection: null,
    classification: 'personal',
    requiresUid: true,
    appendOnly: false,
    deletions: 'sync',
    restore: true,
    idField: 'id',
    independent: 'routines-meta',
  },
  {
    table: 'feedbackThreads',
    remoteCollection: null,
    classification: 'personal',
    requiresUid: true,
    appendOnly: false,
    deletions: 'sync',
    restore: true,
    idField: 'id',
    independent: 'feedback',
  },
  {
    table: 'feedbackMessages',
    remoteCollection: null,
    classification: 'personal',
    requiresUid: true,
    appendOnly: false,
    deletions: 'sync',
    restore: true,
    idField: 'id',
    independent: 'feedback',
  },
  {
    table: 'syncQueue',
    remoteCollection: null,
    classification: 'cache',
    requiresUid: true,
    appendOnly: false,
    deletions: 'none',
    restore: false,
    idField: 'id',
  },
  {
    table: 'syncDeletes',
    remoteCollection: null,
    classification: 'cache',
    requiresUid: true,
    appendOnly: false,
    deletions: 'none',
    restore: false,
    idField: 'id',
  },
  {
    table: 'legacySyncQueue',
    remoteCollection: null,
    classification: 'cache',
    requiresUid: false,
    appendOnly: false,
    deletions: 'none',
    restore: false,
    idField: 'id',
  },
  {
    table: 'legacySyncDeletes',
    remoteCollection: null,
    classification: 'cache',
    requiresUid: false,
    appendOnly: false,
    deletions: 'none',
    restore: false,
    idField: 'id',
  },
  {
    table: 'exercises',
    remoteCollection: null,
    classification: 'shared',
    requiresUid: false,
    appendOnly: false,
    deletions: 'n/a',
    restore: false,
    idField: 'id',
  },
  {
    table: 'sharedExercises',
    remoteCollection: null,
    classification: 'shared',
    requiresUid: false,
    appendOnly: false,
    deletions: 'n/a',
    restore: false,
    idField: 'id',
  },
  {
    table: 'exerciseGymCache',
    remoteCollection: null,
    classification: 'cache',
    requiresUid: false,
    appendOnly: false,
    deletions: 'n/a',
    restore: false,
    idField: 'key',
  },
  {
    table: 'restTimerState',
    remoteCollection: null,
    classification: 'cache',
    requiresUid: false,
    appendOnly: false,
    deletions: 'n/a',
    restore: false,
    idField: 'id',
  },
  {
    table: 'cfTimerState',
    remoteCollection: null,
    classification: 'cache',
    requiresUid: false,
    appendOnly: false,
    deletions: 'n/a',
    restore: false,
    idField: 'id',
  },
  {
    table: 'notifLog',
    remoteCollection: null,
    classification: 'cache',
    requiresUid: false,
    appendOnly: false,
    deletions: 'n/a',
    restore: false,
    idField: 'id',
  },
  {
    table: 'migrationStatus',
    remoteCollection: null,
    classification: 'cache',
    requiresUid: false,
    appendOnly: false,
    deletions: 'n/a',
    restore: false,
    idField: 'id',
  },
  {
    table: 'exerciseKnowledge',
    remoteCollection: null,
    classification: 'cache',
    requiresUid: false,
    appendOnly: false,
    deletions: 'n/a',
    restore: false,
    idField: 'id',
  },
  {
    table: 'knowledgeDocuments',
    remoteCollection: null,
    classification: 'cache',
    requiresUid: false,
    appendOnly: false,
    deletions: 'n/a',
    restore: false,
    idField: 'id',
  },
  {
    table: 'feedbackOutbox',
    remoteCollection: null,
    classification: 'cache',
    requiresUid: false,
    appendOnly: false,
    deletions: 'none',
    restore: false,
    idField: 'id',
  },
  {
    table: 'scoreSnapshots',
    remoteCollection: null,
    classification: 'derived',
    requiresUid: true,
    appendOnly: false,
    deletions: 'n/a',
    restore: false,
    idField: 'id',
  },
];
