import base from './collections/00_base.json';
import ice from './collections/01_ice.json';
import love from './collections/02_love.json';
import friend from './collections/03_friend.json';
import money from './collections/04_money.json';
import power from './collections/05_power.json';
import hard from './collections/06_hard.json';
import ethics from './collections/07_ethics.json';
import adult from './collections/08_adult.json';
import fun from './collections/09_fun.json';
import life from './collections/10_life.json';
import table from './collections/11_table.json';
import classic from './collections/12_classic.json';
import { mergeCollections, type CollectionFile } from './merge';
import { PACK_BY_ID, SELECTABLE_PACK_IDS } from './packs';
import type { PackId, Question } from './types';

export const BASE_QUESTIONS: Question[] = (base as Omit<Question, 'adultOnly'>[]).map((q) => ({
  ...q,
  adultOnly: PACK_BY_ID[q.packId].adult,
}));

export const COLLECTIONS: CollectionFile[] = [ice, love, friend, money, power, hard, ethics, adult, fun, life, table, classic];

export const QUESTIONS = mergeCollections(BASE_QUESTIONS, COLLECTIONS);

const QUESTION_BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]));

/** 랜덤은 켜져 있는 모든 팩을 뜻한다. 성인 카드 제외는 방 상태를 아는 쪽에서 한다. */
export function questionsForPacks(packIds: PackId[]): Question[] {
  const ids: PackId[] = packIds.includes('random') ? SELECTABLE_PACK_IDS : packIds;
  return QUESTIONS.filter((q) => ids.includes(q.packId));
}

export function questionById(id: string): Question | undefined {
  return QUESTION_BY_ID.get(id);
}
