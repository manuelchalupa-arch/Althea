import { describe, expect, it } from 'vitest';
import {
  isPodiumEligible,
  sortPodium,
  summarizeGroup,
  topPodium,
  type GroupPodiumRow,
} from './groupPodium';
import type { SocialEntry } from './types';

function entry(progressIndex: number | null): SocialEntry {
  return {
    uid: Math.random().toString(36),
    name: 'Atleta',
    initials: 'AL',
    weekStart: '2026-12-07',
    sessions: 0,
    weekVolumeKg: 0,
    avgDensity: 0,
    energyPoints: 0,
    perfectDays: 0,
    e1rmBest: 0,
    progressIndex,
    updatedAt: '2026-12-12T00:00:00.000Z',
  };
}

function row(overrides: Partial<GroupPodiumRow>): GroupPodiumRow {
  return {
    groupId: 'g',
    name: 'Grupo',
    avgIp: 0,
    ipCount: 2,
    memberCount: 2,
    ...overrides,
  };
}

const group = { id: 'g1', name: 'Los del barrio', memberIds: ['a', 'b', 'c'] };

describe('summarizeGroup', () => {
  it('promedia solo a quienes ya tienen IP', () => {
    const summary = summarizeGroup(group, [entry(80), entry(60), entry(null)]);
    expect(summary.avgIp).toBe(70);
    expect(summary.ipCount).toBe(2);
    expect(summary.memberCount).toBe(3);
    expect(summary.groupId).toBe('g1');
  });

  it('redondea a un decimal', () => {
    expect(summarizeGroup(group, [entry(80), entry(80), entry(81)]).avgIp).toBe(80.3);
  });

  it('sin IP no inventa promedio', () => {
    const summary = summarizeGroup(group, [entry(null), entry(null)]);
    expect(summary.avgIp).toBe(0);
    expect(summary.ipCount).toBe(0);
  });

  it('acota el IP al rango 0-100', () => {
    expect(summarizeGroup(group, [entry(140), entry(-20)]).avgIp).toBe(50);
  });
});

describe('isPodiumEligible', () => {
  it('un grupo de una persona no compite', () => {
    expect(isPodiumEligible(row({ memberCount: 1, ipCount: 1 }))).toBe(false);
  });

  it('con un solo IP no compite', () => {
    expect(isPodiumEligible(row({ memberCount: 4, ipCount: 1 }))).toBe(false);
  });

  it('dos integrantes con IP sí compiten', () => {
    expect(isPodiumEligible(row({ memberCount: 2, ipCount: 2 }))).toBe(true);
  });
});

describe('topPodium', () => {
  it('ordena por IP y corta en tres', () => {
    const rows = [
      row({ groupId: 'a', name: 'A', avgIp: 40 }),
      row({ groupId: 'b', name: 'B', avgIp: 90 }),
      row({ groupId: 'c', name: 'C', avgIp: 70 }),
      row({ groupId: 'd', name: 'D', avgIp: 60 }),
    ];
    expect(topPodium(rows).map(item => item.groupId)).toEqual(['b', 'c', 'd']);
  });

  it('excluye a los no elegibles antes de cortar', () => {
    const rows = [
      row({ groupId: 'solo', name: 'Solo', avgIp: 99, memberCount: 1, ipCount: 1 }),
      row({ groupId: 'ok', name: 'Ok', avgIp: 10 }),
    ];
    expect(topPodium(rows).map(item => item.groupId)).toEqual(['ok']);
  });

  it('empate estable por nombre', () => {
    const rows = [
      row({ groupId: 'z', name: 'Zeta', avgIp: 50 }),
      row({ groupId: 'a', name: 'Alfa', avgIp: 50 }),
    ];
    expect(sortPodium(rows).map(item => item.name)).toEqual(['Alfa', 'Zeta']);
  });
});
