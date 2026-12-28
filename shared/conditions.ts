export const CONDITION_BANK = [
  '단, 평생 한 번만 고를 수 있다.',
  '상대가 먼저 고른 뒤에만 선택할 수 있다.',
  '고른 선택지는 내일 하루 동안 반대로 살아야 한다.',
  '선택한 이유를 한 문장으로 말해야 한다.',
  '이번엔 친구의 입장에서 고른다.',
  '돈이 전혀 들지 않는다면 선택이 달라지는지 생각한다.',
  '10년 뒤의 나에게 말해 준다는 조건이다.',
  '이번 선택은 비밀로 남길 수 없다.',
  '둘 다 싫다면, 덜 싫은 쪽을 고른다.',
  '가족이 옆에 있다면 어떻게 고를지 생각한다.',
  '선택한 쪽을 한 달 동안 유지해야 한다.',
  '상대가 반대쪽을 골라도 내 선택을 바꿀 수 없다.',
  '이번엔 재미보다 안전을 먼저 본다.',
  '선택한 뒤에는 이유를 바꾸지 않는다.',
  '혼자일 때와 여럿일 때 답이 다르면 여럿일 때를 따른다.',
  '이번 질문은 어린 시절의 나에게 묻는다고 생각한다.',
  '둘 중 하나를 포기해야 한다면 무엇을 지킬지 고른다.',
  '선택한 결과를 친구에게 자랑할 수 있어야 한다.',
];

export function pickCondition(exclude?: string | null): string {
  const pool = CONDITION_BANK.filter((c) => c !== exclude);
  const list = pool.length ? pool : CONDITION_BANK;
  return list[Math.floor(Math.random() * list.length)];
}
