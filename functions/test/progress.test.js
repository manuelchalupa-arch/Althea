const test = require('node:test');
const assert = require('node:assert/strict');
const {
  bandForIp,
  bandsAfterMove,
  normalizeBands,
  percentileForBands,
  readProgressPayload,
} = require('../lib/progress');

test('bandForIp reparte 0-100 en 20 bandas de 5', () => {
  assert.equal(bandForIp(0), 0);
  assert.equal(bandForIp(4), 0);
  assert.equal(bandForIp(5), 1);
  assert.equal(bandForIp(76), 15);
  assert.equal(bandForIp(100), 19);
});

test('normalizeBands siempre devuelve 20 enteros no negativos', () => {
  const bands = normalizeBands([1, -2, 3.9, 'x']);
  assert.equal(bands.length, 20);
  assert.equal(bands[0], 1);
  assert.equal(bands[1], 0);
  assert.equal(bands[2], 3);
  assert.equal(bands[3], 0);
});

test('mover de banda resta la anterior y suma la nueva', () => {
  const bands = normalizeBands([]);
  bands[10] = 2;
  const moved = bandsAfterMove(bands, 10, 12);
  assert.equal(moved[10], 1);
  assert.equal(moved[12], 1);
  assert.equal(
    moved.reduce((sum, value) => sum + value, 0),
    2
  );
});

test('la misma banda no se cuenta dos veces', () => {
  const bands = normalizeBands([]);
  bands[10] = 4;
  const moved = bandsAfterMove(bands, 10, 10);
  assert.equal(moved[10], 4);
});

test('la primera publicación solo suma', () => {
  const moved = bandsAfterMove(normalizeBands([]), null, 7);
  assert.equal(moved[7], 1);
  assert.equal(
    moved.reduce((sum, value) => sum + value, 0),
    1
  );
});

test('el percentil excluye a la propia persona y reparte empates', () => {
  const bands = normalizeBands([]);
  bands[10] = 10; // 10 personas por debajo
  bands[15] = 10; // 10 personas en la misma banda
  assert.equal(percentileForBands(bands, 15), 76);
});

test('con una sola persona el percentil es 0', () => {
  const bands = normalizeBands([]);
  bands[15] = 1;
  assert.equal(percentileForBands(bands, 15), 0);
});

test('el payload exige autenticación', () => {
  assert.throws(
    () => readProgressPayload({ ip: 76 }, undefined),
    error => {
      assert.equal(error.code, 'unauthenticated');
      return true;
    }
  );
});

test('el payload exige un IP entero entre 0 y 100', () => {
  for (const value of [-1, 101, 76.5, '76', null]) {
    assert.throws(
      () => readProgressPayload({ ip: value }, 'uid-1'),
      error => {
        assert.equal(error.code, 'invalid-argument');
        return true;
      }
    );
  }
});

test('el opt-out no exige IP y no expone identidad', () => {
  const payload = readProgressPayload({ optOut: true }, 'uid-1');
  assert.deepEqual(payload, { uid: 'uid-1', ip: null, optOut: true });
});

test('el payload válido solo conserva uid e IP internamente', () => {
  const payload = readProgressPayload({ ip: 76, name: 'Nico', email: 'x@y.z' }, 'uid-1');
  assert.deepEqual(payload, { uid: 'uid-1', ip: 76, optOut: false });
});
