import { PACK_BY_ID } from './packs';
import type { PackId, Question } from './types';

type RealPackId = Exclude<PackId, 'random'>;

export interface CollectionCard {
  id: string;
  packId: string;
  category: string;
  question: string;
  optionA: string;
  optionB: string;
  twist?: string;
  adultOnly: boolean;
}

export interface CollectionFile {
  schemaVersion: number;
  playerRange: number[];
  cardCount: number;
  rules: Record<string, unknown>;
  packs: { id: string; name: string; adultOnly: boolean; count: number }[];
  cards: CollectionCard[];
}

/** 파일의 팩 id를 게임의 카테고리로 잇는다. 같은 카테고리에 팩을 두 개 만들지 않기 위한 표다. */
export const COLLECTION_PACKS: Record<string, RealPackId> = {
  ice: 'mild',
  love: 'romance',
  friend: 'friends',
  money: 'money',
  power: 'imagination',
  hard: 'extreme',
  ethics: 'moral',
  adult: 'adult',
  fun: 'absurd',
  life: 'philosophy',
  table: 'table',
  classic: 'classic',
};

function toQuestion(card: CollectionCard, packAdult: boolean): Question {
  const packId = COLLECTION_PACKS[card.packId];
  if (!packId || !PACK_BY_ID[packId]) throw new Error(`모르는 팩입니다: ${card.packId} (${card.id})`);
  return {
    id: card.id,
    packId,
    title: card.question,
    optionA: card.optionA,
    optionB: card.optionB,
    ...(card.twist ? { twist: card.twist } : {}),
    adultOnly: card.adultOnly || packAdult || PACK_BY_ID[packId].adult,
  };
}

/** id 기준 병합. 이미 있는 id는 그 자리에서 갱신하므로 다시 실행해도 결과가 같다. */
export function mergeCollections(existing: Question[], files: CollectionFile[]): Question[] {
  const byId = new Map(existing.map((q) => [q.id, q]));
  for (const file of files) {
    const adultPacks = new Set(file.packs.filter((p) => p.adultOnly).map((p) => p.id));
    for (const card of file.cards) {
      const next = toQuestion(card, adultPacks.has(card.packId));
      const prev = byId.get(card.id);
      if (prev && prev.packId !== next.packId) {
        throw new Error(`같은 id가 다른 팩에 있습니다: ${card.id} (${prev.packId}, ${next.packId})`);
      }
      byId.set(card.id, next);
    }
  }
  return [...byId.values()];
}
