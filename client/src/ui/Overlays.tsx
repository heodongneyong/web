import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PACKS, PACK_BY_ID, PHASE_LABEL, questionById, sampleQuestions, type VoteChoice } from '@pickside/shared';
import { socket } from '../net/socket';
import { useLocal } from '../store/local';
import { useRoom } from '../store/room';
import { useSession } from '../store/session';

export function CardDetail() {
  return null;
}

function LegacyCardDetail() {
  const detail = useLocal((s) => s.detail);
  const close = useLocal((s) => s.closeDetail);
  const room = useRoom((s) => s.room);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);

  const obj = room?.objects.find((o) => o.id === detail?.objectId);
  const current = room?.currentCard;
  const isCurrent = Boolean(current && obj && current.objectId === obj.id);
  const revealed = Boolean(isCurrent && current?.revealed);
  const q = obj?.cardId ? questionById(obj.cardId) : undefined;
  const faceDown = Boolean(obj && obj.kind === 'card' && !obj.faceUp);
  const hidden = Boolean(isCurrent && !revealed) || faceDown;

  useEffect(() => {
    setZoom(1);
    setTilt({ x: 0, y: 0 });
  }, [detail?.objectId]);

  useEffect(() => {
    if (room?.phase === 'draw' || room?.phase === 'shuffle') close();
  }, [room?.round, room?.phase, close]);

  if (!detail || detail.kind !== 'card' || !obj) return null;

  const pack = obj.packId ? PACK_BY_ID[obj.packId] : undefined;
  const title = hidden ? '아직 공개되지 않은 카드' : revealed ? current?.title : q?.title;
  const optionA = hidden ? '뒷면만 보입니다' : revealed ? current?.optionA : q?.optionA;
  const optionB = hidden ? '내용을 볼 수 없습니다' : revealed ? current?.optionB : q?.optionB;
  const extra = hidden ? undefined : revealed ? current?.extra : q?.extra;
  const canVote = Boolean(revealed && (room?.phase === 'vote' || room?.phase === 'final_vote'));

  const vote = (choice: VoteChoice) => {
    socket.emit('vote', { choice, final: room?.phase === 'final_vote' });
  };

  return (
    <div
      className="absolute inset-0 z-40 flex items-center justify-center"
      style={{ background: 'rgba(8,10,18,0.55)', backdropFilter: 'blur(6px)' }}
      onClick={close}
      data-testid="card-detail"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.35, x: detail.origin.x - window.innerWidth / 2, y: detail.origin.y - window.innerHeight / 2 }}
        animate={{ opacity: 1, scale: zoom, x: 0, y: 0, rotateX: tilt.y, rotateY: tilt.x }}
        exit={{ opacity: 0, scale: 0.4 }}
        transition={{ type: 'spring', stiffness: 160, damping: 20 }}
        className="relative w-[min(520px,86vw)] rounded-[28px] bg-[#f6efe2] p-6 text-[#1b1d27] shadow-2xl"
        style={{ height: '76vh', transformStyle: 'preserve-3d' }}
        onClick={(e) => e.stopPropagation()}
        onMouseMove={(e) => {
          const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
          setTilt({ x: ((e.clientX - r.left) / r.width - 0.5) * 10, y: ((e.clientY - r.top) / r.height - 0.5) * -10 });
        }}
        onWheel={(e) => setZoom((z) => Math.min(1.25, Math.max(0.85, z - e.deltaY * 0.001)))}
      >
        <div className="flex items-center justify-between text-sm font-bold">
          <span>{pack?.icon} {pack?.name || current?.packName || '카드'}</span>
          <span>{hidden ? '' : `${current?.index || ''} · 난이도 ${current?.difficulty || q?.difficulty || '-'}`}</span>
        </div>
        <h2 className="mt-6 text-center text-2xl font-bold leading-snug">{title}</h2>
        <div className="mt-8 grid gap-4">
          <div className="rounded-2xl bg-[#4f7fe0] p-4 text-white">
            <div className="text-xs opacity-80">선택지 A</div>
            <div className="mt-1 text-lg font-bold leading-snug">{optionA}</div>
          </div>
          <div className="text-center text-sm font-bold tracking-[0.3em] text-[#6b4226]">VS</div>
          <div className="rounded-2xl bg-[#e06b5c] p-4 text-white">
            <div className="text-xs opacity-80">선택지 B</div>
            <div className="mt-1 text-lg font-bold leading-snug">{optionB}</div>
          </div>
        </div>
        {extra ? <p className="mt-4 text-center text-sm text-[#5a4636]">추가 조건 · {extra}</p> : null}
        <div className="absolute inset-x-6 bottom-6 flex flex-wrap justify-center gap-2">
          {canVote ? (
            <>
              <button className="pick-btn bg-[#4f7fe0] text-white" onClick={() => vote('A')} data-testid="detail-vote-a">A 선택</button>
              <button className="pick-btn bg-[#e06b5c] text-white" onClick={() => vote('B')} data-testid="detail-vote-b">B 선택</button>
            </>
          ) : null}
          <button className="pick-btn bg-[#ddd3c4]" disabled title="즐겨찾기는 이후 단계에서 제공됩니다">즐겨찾기 · 준비 중</button>
          <button className="pick-btn bg-[#1b1d27] text-white" onClick={close} data-testid="detail-close">닫기</button>
        </div>
      </motion.div>
    </div>
  );
}

export function PackDetail() {
  const detail = useLocal((s) => s.detail);
  const close = useLocal((s) => s.closeDetail);
  const room = useRoom((s) => s.room);
  const setAdultAsk = useLocal((s) => s.setAdultAsk);
  if (!detail || detail.kind !== 'pack' || !room) return null;
  const obj = room.objects.find((o) => o.id === detail.objectId);
  const pack = obj?.packId ? PACK_BY_ID[obj.packId] : undefined;
  if (!pack) return null;
  const selected = room.selectedPacks.includes(pack.id);
  const samples = sampleQuestions(pack.id, 3);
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
        className="w-[min(560px,90vw)] rounded-[28px] p-6 text-[#f6efe2]"
        style={{ background: pack.color }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-4xl">{pack.icon}</div>
        <h2 className="mt-2 text-2xl font-bold">{pack.name}</h2>
        <p className="mt-2 text-sm leading-relaxed opacity-90">{pack.description}</p>
        <p className="mt-3 text-sm">카드 수 {pack.id === 'random' ? '혼합' : sampleQuestions(pack.id, 99).length} · 수위 {pack.heat}</p>
        <div className="mt-4 space-y-2 text-sm">
          {samples.map((q) => (
            <div key={q.id} className="rounded-xl bg-black/20 p-3">
              {q.optionA} vs {q.optionB}
            </div>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <button className="pick-btn bg-[#f6efe2] text-[#1b1d27]" onClick={toggle} data-testid="pack-toggle">
            {selected ? '선택 해제' : '선택'}
          </button>
          <button className="pick-btn bg-black/25" onClick={() => move(-1)}>이전 팩</button>
          <button className="pick-btn bg-black/25" onClick={() => move(1)}>다음 팩</button>
          <button className="pick-btn bg-black/40" onClick={close}>닫기</button>
        </div>
        {pack.id === 'random' ? <p className="mt-3 text-xs">랜덤은 다른 팩과 함께 골라야 합니다.</p> : null}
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

export function Hud() {
  const room = useRoom((s) => s.room);
  const session = useSession();
  const local = useLocal();
  const me = room?.players.find((p) => p.id === session.playerId);
  const [now, setNow] = useState(Date.now());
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

  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between p-4">
        <div className="glass pointer-events-auto rounded-2xl px-4 py-3 text-sm">
          <div className="font-bold text-[#d4b15a]">PickSide</div>
          <div>{room.name}</div>
          <div>초대 코드 {room.code} · {room.players.length}/{room.maxPlayers}</div>
          {room.solo ? <div className="text-[#f2a0b8]">혼자 연습 · 연습 상대와 진행</div> : null}
          <button className="mt-1 text-xs underline" onClick={copyCode}>초대 링크 복사</button>
        </div>
        <div className="glass rounded-2xl px-4 py-3 text-center text-sm">
          <div>{room.round ? `${room.round}라운드` : '대기 중'}</div>
          <div className="font-bold">{PHASE_LABEL[room.phase]}</div>
          <div>{remain !== null ? `남은 시간 ${remain}초` : packNames || '카드팩을 골라 주세요'}</div>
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
        {(room.phase === 'vote' || room.phase === 'final_vote') && (
          <>
            <button className="pick-btn bg-[#4f7fe0] text-white" data-testid="vote-a" onClick={() => socket.emit('vote', { choice: 'A', final: room.phase === 'final_vote' })}>A</button>
            <button className="pick-btn bg-[#e06b5c] text-white" data-testid="vote-b" onClick={() => socket.emit('vote', { choice: 'B', final: room.phase === 'final_vote' })}>B</button>
          </>
        )}
        {room.phase === 'reveal' && <div className="glass rounded-full px-4 py-2">공개까지 {remain ?? 3}</div>}
        {room.phase === 'discuss' && me.isHost && (
          <button className="pick-btn bg-[#d4b15a] text-[#1b1d27]" data-testid="end-discuss" onClick={() => socket.emit('end_discuss')}>토론 종료</button>
        )}
        {room.phase === 'round_end' && me.isHost && (
          <button className="pick-btn bg-[#d4b15a] text-[#1b1d27]" data-testid="next-round" onClick={() => socket.emit('next_round')}>다음 라운드</button>
        )}
      </div>

      <div className="absolute bottom-4 right-4 z-20 flex flex-col gap-2">
        <button className="glass rounded-xl px-3 py-2 text-sm" onClick={() => local.cycleCamera()}>카메라 전환</button>
        <button className="glass rounded-xl px-3 py-2 text-sm" onClick={() => socket.emit('tidy')}>오브젝트 정리</button>
        <div className="glass rounded-xl px-3 py-2 text-xs text-white/60">주사위·칩 · 조작 준비 중</div>
        <div className="glass rounded-xl px-3 py-2 text-xs text-white/60">리액션 · 준비 중</div>
      </div>

      {room.reveal && room.phase !== 'vote' && room.phase !== 'draw' ? (
        <div className="glass absolute left-1/2 top-24 z-10 w-[min(420px,80vw)] -translate-x-1/2 rounded-2xl p-4 text-sm" data-testid="reveal-panel">
          <div className="font-bold">투표 결과 · A {room.reveal.counts.A} / B {room.reveal.counts.B}</div>
          {room.reveal.unanimous ? <div>만장일치</div> : null}
          {room.reveal.minority ? <div>소수 의견 {room.reveal.minority}</div> : null}
          {room.reveal.votes.map((v) => (
            <div key={v.playerId} style={{ color: v.color }}>{v.nickname} · {v.choice}</div>
          ))}
        </div>
      ) : null}

      {room.finalReveal && room.phase === 'round_end' ? (
        <div className="glass absolute left-1/2 top-24 z-10 w-[min(420px,80vw)] -translate-x-1/2 rounded-2xl p-4 text-sm" data-testid="final-panel">
          <div className="font-bold">최종 투표 · A {room.finalReveal.counts.A} / B {room.finalReveal.counts.B}</div>
          <div>의견 변경 {room.finalReveal.changedCount}명</div>
          {room.finalReveal.votes.map((v) => (
            <div key={v.playerId} style={{ color: v.color }}>
              {v.nickname} · {v.first} → {v.final}{v.changed ? ' · 변경' : ''}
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
          <p className="mt-2 max-w-[220px] text-xs text-white/70">카드팩을 클릭해 고르거나, 드래그해 중앙에 놓으면 선택됩니다.</p>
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
  const adultConsentAsk = useLocal((s) => s.adultConsentAsk);
  const setAdultConsentAsk = useLocal((s) => s.setAdultConsentAsk);

  useEffect(() => {
    if (!room) return;
    if (room.selectedPacks.includes('adult') && room.adultConsent[session.playerId] === undefined) {
      setAdultConsentAsk(true);
    }
  }, [room, session.playerId, setAdultConsentAsk]);

  return (
    <>
      {adultAsk ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60">
          <div className="glass w-[min(420px,90vw)] rounded-2xl p-5">
            <h3 className="text-lg font-bold">성인 확인</h3>
            <p className="mt-2 text-sm leading-relaxed">19금 팩은 만 19세 이상만 고를 수 있습니다. 내용은 성인 연애와 관계의 딜레마이며, 노골적인 성적 묘사는 없습니다.</p>
            <div className="mt-4 flex gap-2">
              <button
                className="pick-btn bg-[#d4b15a] text-[#1b1d27]"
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
      {adultConsentAsk && room?.selectedPacks.includes('adult') ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60">
          <div className="glass w-[min(420px,90vw)] rounded-2xl p-5">
            <h3 className="text-lg font-bold">19금 팩 동의</h3>
            <p className="mt-2 text-sm">테이블의 모든 플레이어가 동의해야 이 팩으로 시작할 수 있습니다.</p>
            <div className="mt-4 flex gap-2">
              <button className="pick-btn bg-[#d4b15a] text-[#1b1d27]" onClick={() => { socket.emit('adult_consent', true); setAdultConsentAsk(false); }}>동의합니다</button>
              <button className="pick-btn bg-white/10" onClick={() => { socket.emit('adult_consent', false); setAdultConsentAsk(false); }}>동의하지 않습니다</button>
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
