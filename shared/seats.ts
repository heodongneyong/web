import type { PlayerPublic } from './types';

type Seated = Pick<PlayerPublic, 'id' | 'seat' | 'connected'>;

/** 빈자리를 건너뛰고 시계 방향으로 다음 좌석을 찾는다. 좌석 번호가 커지는 쪽이 시계 방향이다. */
export function nextClockwiseSeat(players: Seated[], fromSeat: number): number | null {
  const seats = players.filter((p) => p.connected).map((p) => p.seat).sort((a, b) => a - b);
  if (!seats.length) return null;
  return seats.find((s) => s > fromSeat) ?? seats[0];
}

/** 테이블을 바라볼 때의 왼쪽과 오른쪽 사람. 두 명이면 둘 다 상대방이다. */
export function neighborsOf<T extends Seated>(players: T[], playerId: string): { left: T; right: T } | null {
  const seated = players.filter((p) => p.connected || p.id === playerId).sort((a, b) => a.seat - b.seat);
  const i = seated.findIndex((p) => p.id === playerId);
  if (i < 0 || seated.length < 2) return null;
  return { left: seated[(i + 1) % seated.length], right: seated[(i - 1 + seated.length) % seated.length] };
}
