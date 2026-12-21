/**
 * Reglas de Firestore verificadas contra el emulador (demo-althea, 127.0.0.1:8080).
 * Si el emulador no está corriendo, la suite se saltea en vez de romper `test:ci`;
 * el informe debe indicar si se ejecutó o no.
 */
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestContext,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

function probePort(host: string, port: number): Promise<boolean> {
  return new Promise(resolve => {
    const socket = connect({ host, port });
    const done = (value: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(500);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

type TestDb = ReturnType<RulesTestContext['firestore']>;

const emulatorAvailable = await probePort('127.0.0.1', 8080);
const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

describe.skipIf(!emulatorAvailable)('reglas Firestore · racha v2 (streakRestMarks)', () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: 'demo-althea',
      firestore: { host: '127.0.0.1', port: 8080, rules },
    });
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  it('solo el dueño lee y escribe sus marcas; otro usuario y anónimo quedan afuera', async () => {
    const alice = env.authenticatedContext('alice').firestore();
    const bob = env.authenticatedContext('bob').firestore();
    const anon = env.unauthenticatedContext().firestore();

    const markRef = (db: TestDb) => db.doc('users/alice/streakRestMarks/2026-12-11');

    const mark = {
      id: '2026-12-11',
      date: '2026-12-11',
      markedAt: '2026-12-11T12:00:00.000Z',
    };

    await assertSucceeds(markRef(alice).set(mark));
    const read = await assertSucceeds(markRef(alice).get());
    expect(read.data()).toEqual(mark);

    // Cancelar = actualizar canceledAt; nunca borrar.
    await assertSucceeds(markRef(alice).set({ ...mark, canceledAt: '2026-12-11T13:00:00.000Z' }));
    const canceled = await assertSucceeds(markRef(alice).get());
    expect(canceled.data()?.canceledAt).toBe('2026-12-11T13:00:00.000Z');

    await assertFails(markRef(bob).get());
    await assertFails(markRef(bob).set(mark));
    await assertFails(
      bob.doc('users/alice/streakRestMarks/2026-12-12').set({
        id: '2026-12-12',
        date: '2026-12-12',
        markedAt: '2026-12-12T12:00:00.000Z',
      })
    );
    await assertFails(markRef(anon).get());
    await assertFails(markRef(anon).set(mark));
  });
});

describe.skipIf(!emulatorAvailable)('reglas Firestore · publicRanking (ranking general)', () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: 'demo-althea',
      firestore: { host: '127.0.0.1', port: 8080, rules },
    });
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  const oldPayload = {
    uid: 'alice',
    name: 'Alice',
    initials: 'AL',
    progressIndex: 60,
    updatedAt: '2026-12-20T12:00:00.000Z',
  };

  it('acepta el documento viejo de 5 campos y el nuevo con eligible/streakDays', async () => {
    const alice = env.authenticatedContext('alice').firestore();
    const ref = alice.doc('publicRanking/alice');

    await assertSucceeds(ref.set(oldPayload));
    expect((await assertSucceeds(ref.get())).data()).toEqual(oldPayload);

    const withEligibility = {
      ...oldPayload,
      eligible: true,
      streakDays: 12,
    };
    await assertSucceeds(ref.set(withEligibility));
    expect((await assertSucceeds(ref.get())).data()).toEqual(withEligibility);

    // Actualización del dueño con ambos campos opcionales en false/0.
    await assertSucceeds(ref.set({ ...oldPayload, eligible: false, streakDays: 0 }));
    expect((await assertSucceeds(ref.get())).data()?.eligible).toBe(false);

    // Sólo `eligible` o sólo `streakDays` también son válidos (opcionales).
    await assertSucceeds(ref.set({ ...oldPayload, eligible: true }));
    await assertSucceeds(ref.set({ ...oldPayload, streakDays: 3 }));
  });

  it('rechaza payloads inválidos sin romper la compatibilidad del viejo', async () => {
    const alice = env.authenticatedContext('alice').firestore();
    const bob = env.authenticatedContext('bob').firestore();
    const anon = env.unauthenticatedContext().firestore();
    const ref = alice.doc('publicRanking/alice');

    await assertSucceeds(ref.set(oldPayload));

    const invalidPayloads: Array<Record<string, unknown>> = [
      { ...oldPayload, extra: true },
      { ...oldPayload, eligible: 'true' },
      { ...oldPayload, eligible: 1 },
      { ...oldPayload, streakDays: -1 },
      { ...oldPayload, streakDays: 1000 },
      { ...oldPayload, streakDays: 5.5 },
      { ...oldPayload, streakDays: '7' },
      { ...oldPayload, streakDays: null },
      { ...oldPayload, uid: 'bob' },
      { ...oldPayload, progressIndex: 101 },
      { ...oldPayload, name: '' },
      { ...oldPayload, initials: 'ABCD' },
      { ...oldPayload, updatedAt: 123 },
      { ...oldPayload, eligible: true, otro: 'x' },
    ];
    for (const payload of invalidPayloads) {
      await assertFails(ref.set(payload));
    }

    // El documento válido inicial sigue intacto tras los intentos rechazados.
    expect((await assertSucceeds(ref.get())).data()).toEqual(oldPayload);

    // Otro usuario no puede escribir la ficha ajena ni borrarla.
    await assertFails(bob.doc('publicRanking/alice').set(oldPayload));
    await assertFails(alice.doc('publicRanking/bob').set({ ...oldPayload, uid: 'bob' }));
    await assertFails(ref.delete());

    // Anónimo no lee ni escribe.
    await assertFails(anon.doc('publicRanking/alice').get());
    await assertFails(anon.doc('publicRanking/alice').set(oldPayload));

    // Un usuario autenticado puede leer el ranking (list) y su propia ficha.
    await assertSucceeds(alice.doc('publicRanking/alice').get());
    await assertSucceeds(bob.doc('publicRanking/alice').get());
  });
});
