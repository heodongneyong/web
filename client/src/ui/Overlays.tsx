import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MODE_LABEL, PACKS, PACK_BY_ID, PHASE_LABEL, REACTIONS, neighborsOf, type PackInfo, type RoomPublic, type VotePick } from '@pickside/shared';
import { socket } from '../net/socket';
import { applyLocalThrow } from '../scene/bodies';
import { useLocal } from '../store/local';
import { useRoom } from '../store/room';
import { useSession } from '../store/session';
import {
  getPeerMute,
  getPeerVolume,
  isMicMuted,
  isPttHeld,
  isPushToTalk,
  setMicMuted,
  setPeerMute,
  setPeerVolume,
  setPushToTalk,
  setPttHeld,
  testMic,
  voiceFailed,
} from '../voice/rtc';

const pickLabel = (pick: VotePick) => (pick === 'pass' ? '패스' : pick);

function usePackInfo(packId: string | undefined, room: RoomPublic | null) {
  const [info, setInfo] = useState<PackInfo | null>(null);
  const consentKey = room ? JSON.stringify([room.players.map((p) => p.id), room.adultConfirmed, room.adultConsent]) : '';
  useEffect(() => {
    if (!packId) return;
    let alive = true;
    socket.emit('pack_info', packId, (next: PackInfo | null) => {
      if (alive) setInfo(next);
    });
    return () => {
      alive = false;
    };
  }, [packId, consentKey]);
  return info && info.packId === packId ? info : null;
}

function SeatHint({ room, playerId }: { room: RoomPublic; playerId: string }) {
  const card = room.currentCard;
  const text = card?.revealed ? [card.title, card.optionA, card.optionB, card.twist].join(' ') : '';
  if (!/(왼쪽|오른쪽) 사람/.test(text)) return null;
  const sides = neighborsOf(room.players, playerId);
  if (!sides) return null;
  return (
    <div className="mt-2 max-w-[220px] border-t border-white/15 pt-2 text-xs font-bold text-[#d4b15a]" data-testid="seat-hint">
      {sides.left.id === sides.right.id
        ? `왼쪽·오른쪽 사람은 모두 ${sides.left.nickname}`
        : `내 왼쪽 ${sides.left.nickname} · 내 오른쪽 ${sides.right.nickname}`}
    </div>
  );
}

function TwistNote({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: 0.5 }}
      className="mt-3 rounded-xl border border-[#d4b15a] bg-[#d4b15a]/20 p-3 text-center"
      data-testid="twist-panel"
    >
      <div className="text-xs font-bold text-[#d4b15a]">반전</div>
      <div className="mt-1 text-base font-bold leading-snug [overflow-wrap:anywhere] [word-break:keep-all]" data-testid="twist-text">{text}</div>
    </motion.div>
  );
}

const luminance = (hex: string) =>
  [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  }, 0);

/** 팩 색 위에서 어두운 글자와 밝은 글자 중 대비가 큰 쪽을 고른다. */
function usesDarkInk(background: string) {
  const bg = luminance(background) + 0.05;
  return bg / (luminance('#1b1d27') + 0.05) > (luminance('#f6efe2') + 0.05) / bg;
}

export function PackDetail() {
  const detail = useLocal((s) => s.detail);
  const close = useLocal((s) => s.closeDetail);
  const room = useRoom((s) => s.room);
  const setAdultAsk = useLocal((s) => s.setAdultAsk);
  const obj = detail?.kind === 'pack' ? room?.objects.find((o) => o.id === detail.objectId) : undefined;
  const pack = obj?.packId ? PACK_BY_ID[obj.packId] : undefined;
  const info = usePackInfo(pack?.id, room);
  if (!detail || !room || !pack) return null;
  const selected = room.selectedPacks.includes(pack.id);
  const dark = usesDarkInk(pack.color);
  const panel = dark ? 'bg-white/45' : 'bg-black/20';
  const side = dark ? 'bg-white/30' : 'bg-black/25';
  const idx = PACKS.findIndex((p) => p.id === pack.id);

  const toggle = () => {
    if (pack.adult && !selected) {
      setAdultAsk(true);
      return;
    }
    socket.emit('select_pack', { packId: pack.id, selected: !selected });
  };

  const move = (dir: number) => {
    const next = PACKS[(idx + dir + PACKS.length) % PACKS.length];
    useLocal.getState().openDetail({ kind: 'pack', objectId: `pack-${next.id}`, origin: detail.origin });
  };

  return (
    <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={close} data-testid="pack-detail">
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.92 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className={`max-h-[92vh] w-[min(560px,90vw)] overflow-y-auto rounded-[28px] p-6 ${dark ? 'text-[#1b1d27]' : 'text-[#f6efe2]'}`}
        data-pack={pack.id}
        style={{ background: pack.color }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-4xl">{pack.icon}</div>
        <h2 className="mt-2 text-2xl font-bold">{pack.name}</h2>
        <p className="mt-2 text-sm leading-relaxed">{pack.description}</p>
        <p className="mt-3 text-sm">카드 수 <span data-testid="pack-count">{info ? info.count : '…'}</span> · 수위 {pack.heat}</p>
        <div className="mt-4 space-y-2 text-sm">
          {info?.samples.map((q) => (
            <div key={q.id} className={`rounded-xl p-3 [word-break:keep-all] ${panel}`} data-testid="pack-sample">
              <div className="font-bold">{q.title}</div>
              {q.optionA} vs {q.optionB}
            </div>
          ))}
          {info?.locked ? (
            <div className={`rounded-xl p-3 ${panel}`} data-testid="pack-locked">예시 질문은 전원이 성인 확인과 동의를 마친 뒤에 볼 수 있습니다.</div>
          ) : null}
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <button className="pick-btn bg-[#f6efe2] text-[#1b1d27]" onClick={toggle} data-testid="pack-toggle">
            {selected ? '선택 해제' : '선택'}
          </button>
          <button className={`pick-btn ${side}`} onClick={() => move(-1)}>이전 팩</button>
          <button className={`pick-btn ${side}`} onClick={() => move(1)}>다음 팩</button>
          <button className={`pick-btn ${dark ? 'bg-white/50' : 'bg-black/40'}`} onClick={close}>닫기</button>
        </div>
      </motion.div>
    </div>
  );
}

export function ChatPanel() {
  const room = useRoom((s) => s.room);
  const hidden = useLocal((s) => s.chatHidden);
  const inspecting = useLocal((s) => s.detail?.kind === 'card' || s.altZoom);
  const scale = useLocal((s) => s.chatScale);
  const setHidden = useLocal((s) => s.setChatHidden);
  const setScale = useLocal((s) => s.setChatScale);
  const [text, setText] = useState('');
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    const pin = () => { el.scrollTop = el.scrollHeight; };
    pin();
    const frame = requestAnimationFrame(pin);
    return () => cancelAnimationFrame(frame);
  }, [room?.chat.length, inspecting, hidden]);
  if (!room) return null;
  if (hidden) {
    return (
      <button className="glass absolute bottom-4 left-4 z-[100001] rounded-full px-3 py-2 text-sm" onClick={() => setHidden(false)}>
        채팅 열기
      </button>
    );
  }
  return (
    <div
      className={`glass absolute bottom-4 left-4 z-[100001] flex min-w-0 flex-col rounded-2xl p-3 ${inspecting ? 'w-[min(280px,30vw)]' : 'w-[min(380px,44vw)]'}`}
      style={{ fontSize: `${scale}rem` }}
      data-testid="chat-panel"
    >
      <div className="mb-2 flex items-center justify-between text-xs text-[#d4b15a]">
        <span>채팅</span>
        <div className="flex gap-2">
          <button onClick={() => setScale(Math.max(0.85, scale - 0.1))}>작게</button>
          <button onClick={() => setScale(Math.min(1.2, scale + 0.1))}>크게</button>
          <button onClick={() => setHidden(true)}>숨기기</button>
        </div>
      </div>
      <div ref={logRef} className="chat-log mb-2 h-40 overflow-x-hidden overflow-y-auto pb-1 text-sm" data-testid="chat-log">
        {room.chat.map((m) => (
          <div key={m.id} className="chat-line mb-1 leading-snug">
            <span style={{ color: m.color }} className="font-bold">{m.nickname}</span>
            <span className="text-[#f6efe2]"> · {m.text}</span>
          </div>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          socket.emit('chat', text);
          setText('');
        }}
      >
        <input
          data-testid="chat-input"
          className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
          placeholder="Enter로 보내기"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </form>
    </div>
  );
}

function VoiceDock() {
  const room = useRoom((s) => s.room);
  const session = useSession();
  const [, bump] = useState(0);
  const [note, setNote] = useState('');
  useEffect(() => {
    const t = window.setInterval(() => bump((n) => n + 1), 400);
    return () => window.clearInterval(t);
  }, []);
  if (!room) return null;
  if (!room.voiceEnabled || room.solo) {
    return <div className="glass rounded-xl px-3 py-2 text-xs text-white/60" data-testid="voice-off">음성 채팅 꺼짐 · 채팅은 사용 가능</div>;
  }
  return (
    <div className="glass w-[220px] rounded-xl px-3 py-2 text-xs" data-testid="voice-panel">
      <div className="mb-1 font-bold text-[#d4b15a]">음성 · 입장 시 음소거</div>
      <div className="flex flex-wrap gap-1">
        <button className="rounded-full bg-white/10 px-2 py-1" data-testid="mic-toggle" onClick={() => setMicMuted(!isMicMuted()).then(() => bump((n) => n + 1))}>
          {isMicMuted() ? '마이크 켜기' : '마이크 끄기'}
        </button>
        <button className="rounded-full bg-white/10 px-2 py-1" data-testid="ptt-toggle" onClick={() => { setPushToTalk(!isPushToTalk()); bump((n) => n + 1); }}>
          {isPushToTalk() ? '누르고 말하기 켜짐' : '누르고 말하기'}
        </button>
        <button
          className="rounded-full bg-white/10 px-2 py-1"
          data-testid="ptt-hold"
          onPointerDown={() => setPttHeld(true)}
          onPointerUp={() => setPttHeld(false)}
          onPointerLeave={() => setPttHeld(false)}
        >
          T 누르기
        </button>
        <button className="rounded-full bg-white/10 px-2 py-1" data-testid="mic-test-hud" onClick={async () => setNote(await testMic())}>마이크 시험</button>
      </div>
      <div className="mt-1 text-white/70" data-testid="voice-status">
        {isMicMuted()
          ? '내 마이크: 음소거'
          : isPushToTalk() && !isPttHeld()
            ? '내 마이크: T를 누르는 동안만 전송'
            : '내 마이크: 전송 중'}
      </div>
      {room.players.filter((p) => p.id !== session.playerId && !p.practice).map((p) => (
        <div key={p.id} className="mt-2">
          <div className="flex items-center justify-between">
            <span>{p.nickname}</span>
            <button data-testid={`mute-${p.id}`} onClick={() => { setPeerMute(p.id, !getPeerMute(p.id)); bump((n) => n + 1); }}>
              {getPeerMute(p.id) ? '소리 켜기' : '이 사람 음소거'}
            </button>
          </div>
          <input
            data-testid={`vol-${p.id}`}
            className="w-full"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={getPeerVolume(p.id)}
            onChange={(e) => { setPeerVolume(p.id, Number(e.target.value)); bump((n) => n + 1); }}
          />
        </div>
      ))}
      {note ? <p className="mt-1 text-[#d4b15a]">{note}</p> : null}
      {voiceFailed() ? <p className="mt-1 text-[#e06b5c]">{voiceFailed()}</p> : null}
    </div>
  );
}

export function Hud() {
  const room = useRoom((s) => s.room);
  const shakeUntil = useRoom((s) => s.shakeUntil);
  const session = useSession();
  const local = useLocal();
  const me = room?.players.find((p) => p.id === session.playerId);
  const [now, setNow] = useState(Date.now());
  const [reactOpen, setReactOpen] = useState(false);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, []);
  const remain = room?.phaseEndsAt ? Math.max(0, Math.ceil((room.phaseEndsAt - now) / 1000)) : null;
  const packNames = useMemo(() => room?.selectedPacks.map((id) => PACK_BY_ID[id]?.shortName).join(', '), [room?.selectedPacks]);
  if (!room || !me) return null;

  const copyCode = async () => {
    const link = `${location.origin}${location.pathname}?join=${room.code}`;
    await navigator.clipboard.writeText(`${room.code} ${link}`);
  };

  const twist = room.currentCard?.twist;
  const phaseLabel = twist && room.phase === 'final_vote' ? '재투표' : room.mode === 'persuade' && room.phase === 'discuss' ? '설득' : PHASE_LABEL[room.phase];

  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between p-4">
        <div className="glass pointer-events-auto rounded-2xl px-4 py-3 text-sm">
          <div className="font-bold text-[#d4b15a]">PickSide</div>
          <div>{room.name}</div>
          <div>초대 코드 {room.code} · {room.players.length}/{room.maxPlayers}</div>
          <div data-testid="mode-label">모드 {MODE_LABEL[room.mode]}</div>
          {room.solo ? <div className="text-[#f2a0b8]">혼자 연습 · 연습 상대와 진행</div> : null}
          <button className="mt-1 text-xs underline" onClick={copyCode}>초대 링크 복사</button>
          <SeatHint room={room} playerId={me.id} />
        </div>
        <div className="glass max-w-[36vw] rounded-2xl px-4 py-3 text-center text-sm">
          <div>{room.round ? `${room.round}라운드` : '대기 중'}</div>
          <div className="font-bold">{phaseLabel}</div>
          <div>{remain !== null ? `남은 시간 ${remain}초` : packNames || '카드팩을 골라 주세요'}</div>
          {room.condition ? <div className="mt-1 text-xs text-[#d4b15a]" data-testid="condition-text">조건 · {room.condition}</div> : null}
          {room.mode === 'unanimous' && room.unanimousTries > 0 && room.phase !== 'round_end' ? (
            <div className="mt-1 text-xs text-[#f2cc8f]" data-testid="unanimous-tries">만장일치 재토론 {room.unanimousTries}/2</div>
          ) : null}
          {room.mode === 'forced' && room.phase === 'discuss' ? (
            <div className="mt-1 text-xs" data-testid="debate-status">
              변론 {room.players.filter((p) => room.debateReady[p.id]).length}/{room.players.filter((p) => p.connected && !p.practice).length}
            </div>
          ) : null}
          {room.dice ? <div className="mt-1 text-xs" data-testid="dice-result">주사위 {room.dice.value} · {room.dice.nickname}</div> : null}
        </div>
        <div className="glass pointer-events-auto flex gap-2 rounded-2xl px-3 py-2 text-sm">
          <button onClick={() => session.setSettings(true)}>환경설정</button>
          <button onClick={() => session.setHowTo(true)}>게임 방법</button>
          <button onClick={() => document.documentElement.requestFullscreen?.()}>전체화면</button>
          <button
            data-testid="leave-room"
            onClick={() => {
              socket.emit('leave_room');
              useRoom.getState().setRoom(null);
              session.clearRoom();
            }}
          >
            방 나가기
          </button>
        </div>
      </div>

      <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 flex-wrap justify-center gap-2">
        {room.phase === 'lobby' && (
          <>
            {!me.isHost && (
              <button className="pick-btn bg-[#d4b15a] text-[#1b1d27]" data-testid="ready-btn" onClick={() => socket.emit('ready', !me.ready)}>
                {me.ready ? '준비 취소' : '준비'}
              </button>
            )}
            {me.isHost && !room.solo && (
              <button className="pick-btn bg-white/15" data-testid="ready-btn" onClick={() => socket.emit('ready', !me.ready)}>
                {me.ready ? '준비 취소' : '준비'}
              </button>
            )}
            {me.isHost && (
              <button className="pick-btn bg-[#d4b15a] text-[#1b1d27]" data-testid="start-btn" onClick={() => socket.emit('start_game')}>
                게임 시작
              </button>
            )}
          </>
        )}
        {room.phase === 'draw' && me.seat === room.drawerSeat && (
          <>
            {!room.currentCard && (
              <button className="pick-btn bg-[#d4b15a] text-[#1b1d27]" data-testid="draw-btn" onClick={() => socket.emit('draw_card')}>
                카드 뽑기
              </button>
            )}
            {room.currentCard && !room.currentCard.revealed && (
              <button className="pick-btn bg-[#d4b15a] text-[#1b1d27]" data-testid="flip-btn" onClick={() => socket.emit('flip', room.currentCard!.objectId)}>
                카드 뒤집기
              </button>
            )}
          </>
        )}
        {room.phase === 'predict' && (
          <>
            <button className="pick-btn bg-[#4f7fe0] text-white" data-testid="predict-a" onClick={() => socket.emit('predict', 'A')}>A로 예측</button>
            <button className="pick-btn bg-[#e06b5c] text-white" data-testid="predict-b" onClick={() => socket.emit('predict', 'B')}>B로 예측</button>
          </>
        )}
        {(room.phase === 'vote' || room.phase === 'final_vote') && (
          <>
            <button className="pick-btn bg-[#4f7fe0] text-white" data-testid="vote-a" onClick={() => socket.emit('vote', { choice: 'A', final: room.phase === 'final_vote' })}>A</button>
            <button className="pick-btn bg-[#e06b5c] text-white" data-testid="vote-b" onClick={() => socket.emit('vote', { choice: 'B', final: room.phase === 'final_vote' })}>B</button>
            <button className="pick-btn bg-white/15" data-testid="vote-pass" onClick={() => socket.emit('vote', { choice: 'pass', final: room.phase === 'final_vote' })}>패스</button>
          </>
        )}
        {room.phase === 'reveal' && <div className="glass rounded-full px-4 py-2">공개까지 {remain ?? 3}</div>}
        {room.phase === 'discuss' && me.isHost && (
          <button className="pick-btn bg-[#d4b15a] text-[#1b1d27]" data-testid="end-discuss" onClick={() => socket.emit('end_discuss')}>
            {room.mode === 'forced' ? '변론 확인 후 종료' : '토론 종료'}
          </button>
        )}
        {room.phase === 'round_end' && me.isHost && (
          <button className="pick-btn bg-[#d4b15a] text-[#1b1d27]" data-testid="next-round" onClick={() => socket.emit('next_round')}>다음 라운드</button>
        )}
      </div>

      <div className="absolute bottom-4 right-4 z-20 flex max-h-[70vh] flex-col items-end gap-2 overflow-y-auto">
        <VoiceDock />
        <button
          className="glass rounded-xl px-3 py-2 text-sm"
          data-testid="roll-dice"
          onClick={() => {
            socket.emit('roll_dice');
            applyLocalThrow('dice-1', { x: 0.35, y: 1.7, z: 0.25 }, { x: 11, y: 8, z: 9 });
          }}
        >
          주사위 굴리기
        </button>
        <button className="glass rounded-xl px-3 py-2 text-sm" onClick={() => local.cycleCamera()}>카메라 전환</button>
        <button className="glass rounded-xl px-3 py-2 text-sm" onClick={() => socket.emit('tidy')}>오브젝트 정리</button>
        <button className="glass rounded-xl px-3 py-2 text-sm" data-testid="react-open" onClick={() => setReactOpen((v) => !v)}>리액션</button>
        {reactOpen ? (
          <div className="glass flex max-w-[240px] flex-wrap gap-1 rounded-xl p-2" data-testid="react-panel">
            {REACTIONS.filter((r) => !r.prank || room.pranksEnabled).map((r) => (
              <button
                key={r.id}
                data-testid={`react-${r.id}`}
                className="rounded-full bg-white/10 px-2 py-1 text-sm"
                onClick={() => socket.emit('react', { kind: r.id, prank: r.prank })}
              >
                {r.emoji} {r.label}
              </button>
            ))}
            {!room.pranksEnabled ? <div className="w-full text-xs text-white/60">방장이 장난을 껐습니다</div> : null}
          </div>
        ) : null}
        {room.phase === 'lobby' && me.isHost ? (
          <div className="glass rounded-xl px-3 py-2 text-xs">
            <button data-testid="toggle-pranks" onClick={() => socket.emit('room_flags', { pranksEnabled: !room.pranksEnabled })}>
              {room.pranksEnabled ? '장난 끄기' : '장난 켜기'}
            </button>
          </div>
        ) : null}
      </div>

      {room.reveal && (room.phase === 'discuss' || room.phase === 'final_vote') ? (
        <div className="glass absolute left-1/2 top-32 z-10 w-[min(420px,80vw)] -translate-x-1/2 rounded-2xl p-4 text-sm" data-testid="reveal-panel">
          <div className="font-bold">투표 결과 · A {room.reveal.counts.A} / B {room.reveal.counts.B}</div>
          {room.reveal.unanimous ? <div>만장일치</div> : null}
          {room.reveal.minority ? <div>소수 의견 {room.reveal.minority}</div> : null}
          <div className="flex flex-wrap gap-x-4">
            {room.reveal.votes.map((v) => (
              <div key={v.playerId} style={{ color: v.color }}>{v.nickname} · {pickLabel(v.choice)}</div>
            ))}
          </div>
          {room.reveal.predictions?.map((p) => (
            <div key={p.playerId}>{p.nickname} → {p.targetName} 예측 {p.guess} · {p.correct ? '적중' : '빗나감'}</div>
          ))}
          <TwistNote text={twist} />
        </div>
      ) : null}

      {room.finalReveal && room.phase === 'round_end' ? (
        <div className="glass absolute left-1/2 top-32 z-10 w-[min(420px,80vw)] -translate-x-1/2 rounded-2xl p-4 text-sm" data-testid="final-panel">
          <div className="font-bold">{twist ? '재투표' : '최종 투표'} · A {room.finalReveal.counts.A} / B {room.finalReveal.counts.B}</div>
          <div>의견 변경 {room.finalReveal.changedCount}명</div>
          {twist && room.mode !== 'condition' ? <div className="text-[#d4b15a]">반전 · {twist}</div> : null}
          {room.finalReveal.modeNote ? <div data-testid="mode-note">{room.finalReveal.modeNote}</div> : null}
          {room.finalReveal.votes.map((v) => (
            <div key={v.playerId} style={{ color: v.color }}>
              {v.nickname} · {pickLabel(v.first)} → {pickLabel(v.final)}{v.changed ? ' · 마음이 바뀜' : ''}
            </div>
          ))}
        </div>
      ) : null}

      {room.phase === 'lobby' ? (
        <div className="glass absolute left-4 top-28 z-10 rounded-2xl p-3 text-sm">
          <div className="mb-2 font-bold">좌석</div>
          {Array.from({ length: room.maxPlayers }).map((_, seat) => {
            const seated = room.players.find((p) => p.seat === seat);
            return (
              <button
                key={seat}
                className="mb-1 block w-full rounded-lg bg-white/5 px-2 py-1 text-left"
                onClick={() => socket.emit('sit', seat)}
              >
                {seat + 1}번 {seated ? seated.nickname : '빈자리'}
              </button>
            );
          })}
          <p className="mt-2 max-w-[220px] text-xs text-white/70">카드팩을 클릭해 고르거나, 드래그해 중앙에 놓으면 선택됩니다. 주사위와 칩은 집어서 던질 수 있습니다.</p>
          <div className="mt-2 flex flex-wrap gap-1">
            {(['body', 'hair', 'hat', 'accessory', 'skin'] as const).map((key) => (
              <button
                key={key}
                className="rounded-full bg-white/10 px-2 py-1 text-xs"
                data-testid={`lobby-avatar-${key}`}
                onClick={() => {
                  const next = { ...session.avatar, [key]: (session.avatar[key] + 1) % (key === 'hair' ? 5 : 4) };
                  session.setAvatar(next);
                  socket.emit('avatar', next);
                }}
              >
                {key === 'body' ? '옷' : key === 'hair' ? '머리' : key === 'hat' ? '모자' : key === 'accessory' ? '장식' : '피부'} 바꾸기
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {shakeUntil > now ? (
        <div className="glass absolute left-1/2 top-40 z-30 -translate-x-1/2 rounded-full px-4 py-2 text-sm" data-testid="prank-shake">
          테이블이 흔들립니다
        </div>
      ) : null}

      {room.phase === 'vote' || room.phase === 'final_vote' ? (
        <div className="glass absolute right-4 top-28 z-10 max-w-[220px] rounded-xl px-3 py-2 text-xs" data-testid="vote-chip-hint">
          내 투표 칩은 내용이 보이지 않습니다. 먼저 A 또는 B를 고른 뒤 칩을 투표함에 놓을 수 있습니다.
        </div>
      ) : null}
    </>
  );
}

export function AdultModals() {
  const room = useRoom((s) => s.room);
  const session = useSession();
  const adultAsk = useLocal((s) => s.adultAsk);
  const setAdultAsk = useLocal((s) => s.setAdultAsk);
  const needsConsent = Boolean(room?.selectedPacks.includes('adult') && room.adultConsent[session.playerId] === undefined);

  return (
    <>
      {adultAsk ? (
        <div className="fixed inset-0 z-[100002] flex items-center justify-center bg-black/60">
          <div className="glass w-[min(420px,90vw)] rounded-2xl p-5">
            <h3 className="text-lg font-bold">성인 확인</h3>
            <p className="mt-2 text-sm leading-relaxed">19금 팩은 만 19세 이상만 고를 수 있습니다. 내용은 성인 연애와 관계의 딜레마이며, 노골적인 성적 묘사는 없습니다.</p>
            <div className="mt-4 flex gap-2">
              <button
                className="pick-btn bg-[#d4b15a] text-[#1b1d27]"
                data-testid="adult-confirm"
                onClick={() => {
                  socket.emit('adult_confirm', true);
                  socket.emit('select_pack', { packId: 'adult', selected: true });
                  setAdultAsk(false);
                }}
              >
                만 19세 이상입니다
              </button>
              <button className="pick-btn bg-white/10" onClick={() => { socket.emit('adult_confirm', false); setAdultAsk(false); }}>취소</button>
            </div>
          </div>
        </div>
      ) : null}
      {needsConsent ? (
        <div className="fixed inset-0 z-[100002] flex items-center justify-center bg-black/60">
          <div className="glass w-[min(420px,90vw)] rounded-2xl p-5">
            <h3 className="text-lg font-bold">19금 팩 동의</h3>
            <p className="mt-2 text-sm">만 19세 이상만 동의할 수 있습니다. 테이블의 모든 플레이어가 확인하고 동의해야 이 팩으로 시작할 수 있습니다.</p>
            <div className="mt-4 flex gap-2">
              <button className="pick-btn break-keep bg-[#d4b15a] text-[#1b1d27]" data-testid="adult-agree" onClick={() => { socket.emit('adult_confirm', true); socket.emit('adult_consent', true); }}>만 19세 이상이며 동의합니다</button>
              <button className="pick-btn break-keep bg-white/10" data-testid="adult-decline" onClick={() => { socket.emit('adult_consent', false); }}>동의하지 않습니다</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function Toast() {
  const error = useRoom((s) => s.error);
  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(() => useRoom.getState().setError(null), 2800);
    return () => window.clearTimeout(t);
  }, [error]);
  if (!error) return null;
  return <div className="absolute left-1/2 top-20 z-50 -translate-x-1/2 rounded-full bg-[#e06b5c] px-4 py-2 text-sm">{error}</div>;
}

export function AnimateLayer() {
  return (
    <AnimatePresence>
      <PackDetail key="pack-detail" />
    </AnimatePresence>
  );
}
