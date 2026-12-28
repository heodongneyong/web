import { motion } from 'framer-motion';
import { useMemo, useState, type ReactNode } from 'react';
import {
  ACCESSORY_LABELS,
  BODY_LABELS,
  HAT_LABELS,
  MODE_HELP,
  MODE_LABEL,
  SEAT_COLORS,
  type AvatarLook,
  type GameMode,
} from '@pickside/shared';
import { emitAck, socket, type AckRoom } from '../net/socket';
import { useRoom } from '../store/room';
import { useSession } from '../store/session';
import { setMusicVolume, setSfxVolume } from '../audio/sfx';
import { isMicMuted, setMicMuted, testMic, voiceFailed } from '../voice/rtc';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-[#d4b15a]">{label}</span>
      {children}
    </label>
  );
}

const inputClass = 'w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 outline-none';
const MODES = Object.keys(MODE_LABEL) as GameMode[];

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
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="glass max-h-[92vh] w-[min(560px,94vw)] overflow-y-auto rounded-[28px] p-6">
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
                enter(await emitAck<AckRoom>('create_solo', { nickname: session.nickname, color: session.color, avatar: session.avatar, mode: session.soloMode }));
              }}
            >
              혼자 연습하기
            </button>
            <button className="pick-btn bg-white/5 text-white/60" onClick={() => session.setComingSoon('카드 컬렉션')}>카드 컬렉션 · 준비 중</button>
            <button className="pick-btn bg-white/5 text-white/60" onClick={() => session.setComingSoon('커스텀 카드 제작')}>커스텀 카드 · 준비 중</button>
            <button className="pick-btn bg-white/10" data-testid="character-btn" onClick={() => session.setScreen('character')}>캐릭터 설정</button>
            <button className="pick-btn bg-white/10" onClick={() => session.setSettings(true)}>환경설정</button>
            <button className="pick-btn bg-white/10" onClick={() => session.setHowTo(true)}>게임 방법</button>
          </div>
        )}
        {session.screen === 'create' && <CreateForm onBack={() => session.setScreen('menu')} onDone={enter} />}
        {session.screen === 'join' && <JoinForm initialCode={joinCode} onBack={() => session.setScreen('menu')} onDone={enter} />}
        {session.screen === 'character' && <CharacterForm onBack={() => session.setScreen('menu')} />}
      </motion.div>
    </div>
  );
}

function CharacterForm({ onBack }: { onBack: () => void }) {
  const session = useSession();
  const look = session.avatar;
  const set = (patch: Partial<AvatarLook>) => {
    const next = { ...look, ...patch };
    session.setAvatar(next);
    if (session.roomCode) socket.emit('avatar', next);
  };
  const row = (label: string, key: keyof AvatarLook, names: string[]) => (
    <div>
      <div className="mb-1 text-sm text-[#d4b15a]">{label}</div>
      <div className="flex flex-wrap gap-2">
        {names.map((name, i) => (
          <button
            key={name}
            data-testid={`avatar-${key}-${i}`}
            className={`rounded-full px-3 py-1 text-sm ${look[key] === i ? 'bg-[#d4b15a] text-[#1b1d27]' : 'bg-white/10'}`}
            onClick={() => set({ [key]: i })}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="mt-5 grid gap-3" data-testid="character-panel">
      {row('옷', 'body', BODY_LABELS)}
      {row('머리', 'hair', ['짧은 머리', '갈색', '금발', '검정', '붉은빛'])}
      {row('모자', 'hat', HAT_LABELS)}
      {row('장식', 'accessory', ACCESSORY_LABELS)}
      {row('피부', 'skin', ['밝은', '중간', '구릿빛', '짙은'])}
      <p className="text-xs text-white/60">고른 모습은 같은 방의 다른 플레이어에게도 보입니다.</p>
      <button className="pick-btn bg-white/10" onClick={onBack}>뒤로</button>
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
  const [mode, setMode] = useState<GameMode>('normal');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [pranksEnabled, setPranksEnabled] = useState(true);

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
      <Field label="게임 모드">
        <select data-testid="mode-select" className={inputClass} value={mode} onChange={(e) => setMode(e.target.value as GameMode)}>
          {MODES.map((id) => (
            <option key={id} value={id}>{MODE_LABEL[id]}</option>
          ))}
        </select>
      </Field>
      <p className="text-xs text-white/60">{MODE_HELP[mode]}</p>
      <Field label="투표 제한시간(초)"><input className={inputClass} type="number" min={10} max={90} value={voteTimeLimit} onChange={(e) => setVote(Number(e.target.value))} /></Field>
      <Field label="토론 제한시간(초)"><input className={inputClass} type="number" min={10} max={180} value={discussTimeLimit} onChange={(e) => setDiscuss(Number(e.target.value))} /></Field>
      <label className="flex items-center gap-2 text-sm">
        <input data-testid="voice-toggle" type="checkbox" checked={voiceEnabled} onChange={(e) => setVoiceEnabled(e.target.checked)} />
        음성 채팅 사용
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input data-testid="prank-toggle" type="checkbox" checked={pranksEnabled} onChange={(e) => setPranksEnabled(e.target.checked)} />
        장난 허용
      </label>
      <div className="rounded-xl bg-white/5 p-3 text-xs text-white/60">
        테이블 테마: 기본 카페만 가능 · AI 플레이어 · 준비 중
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
              mode,
              voiceEnabled,
              pranksEnabled,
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
  const room = useRoom((s) => s.room);
  const [micNote, setMicNote] = useState('');
  return (
    <>
      {session.howTo ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55" onClick={() => session.setHowTo(false)}>
          <div className="glass max-h-[80vh] w-[min(560px,92vw)] overflow-y-auto rounded-2xl p-5 text-sm leading-relaxed" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold">게임 방법</h3>
            <p className="mt-2">카드팩을 중앙에 놓고 섞은 뒤, 순서대로 한 장을 뽑아 뒤집습니다. 모두가 비밀로 A 또는 B를 고르고, 동시에 공개한 다음 채팅으로 이야기합니다. 최종 투표에서 생각이 바뀌었는지도 보여 줍니다.</p>
            <p className="mt-2">좌클릭은 카드 상세보기, 5px 이상 끌면 집기입니다. 빠르게 놓으면 던집니다. 주사위는 클릭하거나 던져 굴립니다. 상세보기는 내 화면에만 열립니다. F 뒤집기, S 섞기, G 모으기, Space 기본 시점, V 시점 변경, T 누르고 말하기, ESC 취소.</p>
            <p className="mt-2">우클릭 드래그로 회전, 휠로 확대, 휠 클릭 드래그로 이동합니다. 음성은 입장 시 음소거이며, 실패해도 채팅은 됩니다.</p>
            <button className="pick-btn mt-4 bg-[#d4b15a] text-[#1b1d27]" onClick={() => session.setHowTo(false)}>닫기</button>
          </div>
        </div>
      ) : null}
      {session.settings ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55" onClick={() => session.setSettings(false)}>
          <div className="glass w-[min(420px,92vw)] rounded-2xl p-5 text-sm" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold">환경설정</h3>
            <p className="mt-2">개인 카메라, 채팅, 음량은 이 화면에서만 바뀝니다.</p>
            <label className="mt-3 block">
              효과음 {Math.round(session.sfxVolume * 100)}
              <input data-testid="sfx-volume" className="mt-1 w-full" type="range" min={0} max={1} step={0.05} value={session.sfxVolume} onChange={(e) => { const v = Number(e.target.value); session.setSfxVolume(v); setSfxVolume(v); }} />
            </label>
            <label className="mt-3 block">
              음악 {Math.round(session.musicVolume * 100)}
              <input data-testid="music-volume" className="mt-1 w-full" type="range" min={0} max={1} step={0.05} value={session.musicVolume} onChange={(e) => { const v = Number(e.target.value); session.setMusicVolume(v); setMusicVolume(v); }} />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="pick-btn bg-white/10" data-testid="mic-test" onClick={async () => setMicNote(await testMic())}>마이크 시험</button>
              <button className="pick-btn bg-white/10" onClick={() => setMicMuted(!isMicMuted())}>{isMicMuted() ? '마이크 켜기' : '마이크 끄기'}</button>
            </div>
            {micNote ? <p className="mt-2 text-xs text-[#d4b15a]">{micNote}</p> : null}
            {voiceFailed() ? <p className="mt-2 text-xs text-[#e06b5c]">{voiceFailed()}</p> : null}
            {room && !room.voiceEnabled ? <p className="mt-2 text-xs text-white/60">이 방은 음성 채팅을 사용하지 않습니다.</p> : null}
            <button className="pick-btn mt-4 bg-[#d4b15a] text-[#1b1d27]" onClick={() => session.setSettings(false)}>닫기</button>
          </div>
        </div>
      ) : null}
      {session.comingSoon ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55" onClick={() => session.setComingSoon(null)}>
          <div className="glass w-[min(380px,92vw)] rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold">{session.comingSoon}</h3>
            <p className="mt-2 text-sm">이 기능은 아직 준비 중입니다. 컬렉션, 커스텀 카드, AI, 추가 테마는 다음 단계에서 제공합니다.</p>
            <button className="pick-btn mt-4 bg-[#d4b15a] text-[#1b1d27]" onClick={() => session.setComingSoon(null)}>닫기</button>
          </div>
        </div>
      ) : null}
    </>
  );
}
