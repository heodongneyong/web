import { motion } from 'framer-motion';
import { useMemo, useState, type ReactNode } from 'react';
import { SEAT_COLORS } from '@pickside/shared';
import { emitAck, type AckRoom } from '../net/socket';
import { useRoom } from '../store/room';
import { useSession } from '../store/session';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-[#d4b15a]">{label}</span>
      {children}
    </label>
  );
}

const inputClass = 'w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 outline-none';

export function Menu() {
  const session = useSession();
  const params = useMemo(() => new URLSearchParams(location.search), []);
  const joinCode = params.get('join') || '';

  const enter = (res: AckRoom) => {
    if (!res.ok) {
      useRoom.getState().setError(res.error);
      return;
    }
    useRoom.getState().setRoom(res.room);
    session.setPlayer(res.playerId, res.room.code);
  };

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center p-6">
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="glass w-[min(520px,94vw)] rounded-[28px] p-6">
        <div className="text-sm tracking-[0.3em] text-[#d4b15a]">PICKSIDE</div>
        <h1 className="mt-2 text-3xl font-bold">테이블에 앉아, 편을 고르세요</h1>
        <p className="mt-2 text-sm text-white/70">회원가입 없이 닉네임만으로 들어갑니다.</p>
        <div className="mt-4 grid gap-3">
          <Field label="닉네임">
            <input data-testid="nickname" className={inputClass} value={session.nickname} maxLength={12} onChange={(e) => session.setNickname(e.target.value)} placeholder="테이블에서 불릴 이름" />
          </Field>
          <div className="flex gap-2">
            {SEAT_COLORS.map((c) => (
              <button key={c} className="h-8 w-8 rounded-full border-2" style={{ background: c, borderColor: session.color === c ? '#f6efe2' : 'transparent' }} onClick={() => session.setColor(c)} />
            ))}
          </div>
        </div>
        {session.screen === 'menu' && (
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button className="pick-btn bg-[#d4b15a] text-[#1b1d27]" data-testid="create-room" onClick={() => session.setScreen('create')}>방 만들기</button>
            <button className="pick-btn bg-white/10" data-testid="join-room" onClick={() => session.setScreen('join')}>방 참가하기</button>
            <button
              className="pick-btn bg-white/10"
              data-testid="solo-play"
              onClick={async () => {
                if (!session.nickname.trim()) return useRoom.getState().setError('닉네임을 입력해 주세요.');
                enter(await emitAck<AckRoom>('create_solo', { nickname: session.nickname, color: session.color, avatar: session.avatar }));
              }}
            >
              혼자 연습하기
            </button>
            <button className="pick-btn bg-white/5 text-white/60" onClick={() => session.setComingSoon('카드 컬렉션')}>카드 컬렉션 · 준비 중</button>
            <button className="pick-btn bg-white/5 text-white/60" onClick={() => session.setComingSoon('커스텀 카드 제작')}>커스텀 카드 · 준비 중</button>
            <button className="pick-btn bg-white/5 text-white/60" onClick={() => session.setComingSoon('캐릭터 설정')}>캐릭터 설정 · 준비 중</button>
            <button className="pick-btn bg-white/10" onClick={() => session.setSettings(true)}>환경설정</button>
            <button className="pick-btn bg-white/10" onClick={() => session.setHowTo(true)}>게임 방법</button>
          </div>
        )}
        {session.screen === 'create' && <CreateForm onBack={() => session.setScreen('menu')} onDone={enter} />}
        {session.screen === 'join' && <JoinForm initialCode={joinCode} onBack={() => session.setScreen('menu')} onDone={enter} />}
      </motion.div>
    </div>
  );
}

function CreateForm({ onBack, onDone }: { onBack: () => void; onDone: (res: AckRoom) => void }) {
  const session = useSession();
  const [name, setName] = useState(`${session.nickname || '손님'}의 테이블`);
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [password, setPassword] = useState('');
  const [voteTimeLimit, setVote] = useState(30);
  const [discussTimeLimit, setDiscuss] = useState(60);

  return (
    <div className="mt-5 grid gap-3">
      <Field label="방 이름"><input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="최대 인원">
        <select className={inputClass} value={maxPlayers} onChange={(e) => setMaxPlayers(Number(e.target.value))}>
          <option value={2}>2명</option>
          <option value={3}>3명</option>
          <option value={4}>4명</option>
        </select>
      </Field>
      <Field label="공개 여부">
        <select className={inputClass} value={visibility} onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}>
          <option value="public">공개</option>
          <option value="private">비공개</option>
        </select>
      </Field>
      <Field label="비밀번호 (선택)"><input className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      <Field label="투표 제한시간(초)"><input className={inputClass} type="number" min={10} max={90} value={voteTimeLimit} onChange={(e) => setVote(Number(e.target.value))} /></Field>
      <Field label="토론 제한시간(초)"><input className={inputClass} type="number" min={10} max={180} value={discussTimeLimit} onChange={(e) => setDiscuss(Number(e.target.value))} /></Field>
      <div className="rounded-xl bg-white/5 p-3 text-xs text-white/60">
        게임 모드: 일반만 가능 · 테이블 테마: 기본 카페만 가능<br />
        음성 채팅 · 준비 중 · AI 플레이어 · 준비 중
      </div>
      <div className="flex gap-2">
        <button
          className="pick-btn bg-[#d4b15a] text-[#1b1d27]"
          data-testid="confirm-create"
          onClick={async () => {
            if (!session.nickname.trim()) return useRoom.getState().setError('닉네임을 입력해 주세요.');
            onDone(await emitAck<AckRoom>('create_room', {
              nickname: session.nickname,
              name,
              maxPlayers,
              visibility,
              password,
              voteTimeLimit,
              discussTimeLimit,
              avatar: session.avatar,
              color: session.color,
            }));
          }}
        >
          방 만들기
        </button>
        <button className="pick-btn bg-white/10" onClick={onBack}>뒤로</button>
      </div>
    </div>
  );
}

function JoinForm({ initialCode, onBack, onDone }: { initialCode: string; onBack: () => void; onDone: (res: AckRoom) => void }) {
  const session = useSession();
  const [code, setCode] = useState(initialCode);
  const [password, setPassword] = useState('');
  return (
    <div className="mt-5 grid gap-3">
      <Field label="6자리 초대 코드">
        <input data-testid="join-code" className={inputClass} value={code} maxLength={6} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
      </Field>
      <Field label="비밀번호 (있으면)"><input className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      <div className="flex gap-2">
        <button
          className="pick-btn bg-[#d4b15a] text-[#1b1d27]"
          data-testid="confirm-join"
          onClick={async () => {
            if (!session.nickname.trim()) return useRoom.getState().setError('닉네임을 입력해 주세요.');
            onDone(await emitAck<AckRoom>('join_room', {
              nickname: session.nickname,
              code,
              password,
              avatar: session.avatar,
              color: session.color,
            }));
          }}
        >
          참가하기
        </button>
        <button className="pick-btn bg-white/10" onClick={onBack}>뒤로</button>
      </div>
    </div>
  );
}

export function HelpModals() {
  const session = useSession();
  return (
    <>
      {session.howTo ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55" onClick={() => session.setHowTo(false)}>
          <div className="glass max-h-[80vh] w-[min(560px,92vw)] overflow-y-auto rounded-2xl p-5 text-sm leading-relaxed" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold">게임 방법</h3>
            <p className="mt-2">카드팩을 중앙에 놓고 섞은 뒤, 순서대로 한 장을 뽑아 뒤집습니다. 모두가 비밀로 A 또는 B를 고르고, 동시에 공개한 다음 채팅으로 이야기합니다. 최종 투표에서 생각이 바뀌었는지도 보여 줍니다.</p>
            <p className="mt-2">좌클릭은 카드 상세보기, 5px 이상 끌면 집기입니다. 상세보기는 내 화면에만 열립니다. F 뒤집기, S 섞기, G 모으기, Space 기본 시점, V 시점 변경, ESC 취소.</p>
            <p className="mt-2">우클릭 드래그로 회전, 휠로 확대, 휠 클릭 드래그로 이동합니다.</p>
            <button className="pick-btn mt-4 bg-[#d4b15a] text-[#1b1d27]" onClick={() => session.setHowTo(false)}>닫기</button>
          </div>
        </div>
      ) : null}
      {session.settings ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55" onClick={() => session.setSettings(false)}>
          <div className="glass w-[min(420px,92vw)] rounded-2xl p-5 text-sm" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold">환경설정</h3>
            <p className="mt-2">개인 카메라와 채팅 표시는 이 화면에서만 바뀝니다. 음량과 음성은 2차에서 제공합니다.</p>
            <p className="mt-2 text-white/60">효과음 · 준비 중</p>
            <button className="pick-btn mt-4 bg-[#d4b15a] text-[#1b1d27]" onClick={() => session.setSettings(false)}>닫기</button>
          </div>
        </div>
      ) : null}
      {session.comingSoon ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55" onClick={() => session.setComingSoon(null)}>
          <div className="glass w-[min(380px,92vw)] rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold">{session.comingSoon}</h3>
            <p className="mt-2 text-sm">이 기능은 아직 준비 중입니다. 지금은 방 만들기, 참가, 혼자 연습만 할 수 있습니다.</p>
            <button className="pick-btn mt-4 bg-[#d4b15a] text-[#1b1d27]" onClick={() => session.setComingSoon(null)}>닫기</button>
          </div>
        </div>
      ) : null}
    </>
  );
}
