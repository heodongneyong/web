import type { PackId, Question } from './types';
import data from './questions-data.json';

export const QUESTIONS = data as Question[];

export const QUESTIONS_BY_PACK = QUESTIONS.reduce(
  (acc, q) => {
    (acc[q.packId] ||= []).push(q);
    return acc;
  },
  {} as Record<string, Question[]>,
);

export function questionsForPacks(packIds: PackId[]): Question[] {
  const real = packIds.filter((id) => id !== 'random') as Exclude<PackId, 'random'>[];
  const source = real.length ? real : (['mild'] as const);
  const useRandom = packIds.includes('random');
  const pool = source.flatMap((id) => QUESTIONS_BY_PACK[id] || []);
  if (!useRandom) return pool;
  return pool;
}

export function questionById(id: string): Question | undefined {
  return QUESTIONS.find((q) => q.id === id);
}

export function sampleQuestions(packId: PackId, n = 3): Question[] {
  if (packId === 'random') return QUESTIONS.slice(0, n);
  return (QUESTIONS_BY_PACK[packId] || []).slice(0, n);
}
