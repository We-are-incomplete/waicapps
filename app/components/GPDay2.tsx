'use client';

import { useState, useEffect, useCallback } from 'react';

// 🎨 カラーパターンの定義（Tournament.tsx と共通）
const COLOR_CYCLE = [
  { name: 'white',  bg: '#ffffff', text: '#222222', border: '#cccccc' },
  { name: 'red',    bg: '#ffebee', text: '#c62828', border: '#ffcdd2' },
  { name: 'blue',   bg: '#e3f2fd', text: '#1565c0', border: '#bbdefb' },
  { name: 'yellow', bg: '#fffde7', text: '#f57f17', border: '#fff9c4' },
  { name: 'green',  bg: '#e8f5e9', text: '#2e7d32', border: '#c8e6c9' },
  { name: 'gray',   bg: '#f5f5f5', text: '#616161', border: '#e0e0e0' },
];

// プレイヤーのデータ型
interface PlayerData {
  id: number;
  name: string;
  deck: string;
  detail: string;
  colorIndex: number;
}

// 各試合の勝者IDを保持する型（未確定は null）
type WinnersState = {
  r1: (number | null)[]; // 8試合 (M1〜M8)
  r2: (number | null)[]; // 4試合 (2回戦)
  r3: (number | null)[]; // 2試合 (準決勝)
  final: number | null;  // 決勝戦
  third: number | null;  // 3位決定戦
};

const ROUND_LABELS = ['1回戦', '2回戦', '3回戦（準決勝）', '決勝・3位決定戦'];

const createInitialPlayers = (): PlayerData[] =>
  Array.from({ length: 16 }, (_, i) => ({
    id: i + 1,
    name: `プレイヤー ${i + 1}`,
    deck: `デッキ名 ${i + 1}`,
    detail: '',
    colorIndex: 0,
  }));

const createInitialWinners = (): WinnersState => ({
  r1: Array(8).fill(null),
  r2: Array(4).fill(null),
  r3: Array(2).fill(null),
  final: null,
  third: null,
});

export default function GPDay2() {
  const [mode, setMode] = useState<'preview' | 'settings'>('preview');
  const [round, setRound] = useState<number>(0); // 0: 1回戦, 1: 2回戦, 2: 3回戦, 3: 決勝・3位決定戦

  const [eventName, setEventName] = useState<string>('GP Day2');
  const [eventList, setEventList] = useState<string[]>(['GP Day2']);
  const [newEventName, setNewEventName] = useState<string>('');

  const [players, setPlayers] = useState<PlayerData[]>(createInitialPlayers);
  const [winners, setWinners] = useState<WinnersState>(createInitialWinners);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');

  // 🔄 スプレッドシートから読み込み
  const fetchTournamentData = useCallback(async (targetEvent?: string) => {
    setIsLoading(true);
    setStatusMessage('');
    try {
      const url = targetEvent
        ? `/api/tournament?event=${encodeURIComponent(targetEvent)}`
        : '/api/tournament';

      const res = await fetch(url, {
        headers: { 'X-API-KEY': process.env.NEXT_PUBLIC_API_KEY || '' },
        credentials: 'include',
        cache: 'no-store',
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `HTTPエラー: ${res.status}`);
      }
      const data = await res.json();

      if (data.eventName) setEventName(data.eventName);
      if (Array.isArray(data.events) && data.events.length > 0) setEventList(data.events);

      if (Array.isArray(data.players) && data.players.length === 16) {
        setPlayers(
          data.players.map((p: any) => ({
            id: Number(p.id),
            name: p.name || '',
            deck: p.deck || '',
            detail: p.detail || '',
            colorIndex: typeof p.colorIndex === 'number' ? p.colorIndex : 0,
          }))
        );
      } else {
        setPlayers(createInitialPlayers());
      }

      if (data.winners && Array.isArray(data.winners.r1)) {
        setWinners({
          r1: data.winners.r1,
          r2: data.winners.r2 || Array(4).fill(null),
          r3: data.winners.r3 || Array(2).fill(null),
          final: data.winners.final ?? null,
          third: data.winners.third ?? null,
        });
      } else {
        setWinners(createInitialWinners());
      }
    } catch (e: any) {
      console.error(e);
      setStatusMessage(`⚠️ ${e.message || 'データの読み込みに失敗しました'}`);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTournamentData();
  }, [fetchTournamentData]);

  // 💾 スプレッドシートへ全体保存（新規イベント作成時やリセット反映用）
  const handleSaveToSheet = async (
    targetPlayers: PlayerData[] = players,
    targetWinners: WinnersState = winners,
    targetEvent: string = eventName
  ) => {
    setIsSaving(true);
    setStatusMessage('保存中...');
    try {
      const res = await fetch('/api/tournament', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-KEY': process.env.NEXT_PUBLIC_API_KEY || '',
        },
        credentials: 'include',
        body: JSON.stringify({
          eventName: targetEvent,
          players: targetPlayers,
          winners: targetWinners,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `HTTPエラー: ${res.status}`);
      }
      setStatusMessage('✅ スプレッドシートに保存しました');
      setEventList((prev) => [targetEvent, ...prev.filter((ev) => ev !== targetEvent)]);
      setTimeout(() => setStatusMessage(''), 3000);
    } catch (e: any) {
      console.error(e);
      setStatusMessage(`⚠️ ${e.message || '保存に失敗しました'}`);
    } finally {
      setIsSaving(false);
    }
  };

  // 🟦 1プレイヤー分のみを部分更新（同時編集で他の人を消さない）
  const handleSaveSinglePlayer = async (player: PlayerData) => {
    setIsSaving(true);
    setStatusMessage(`プレイヤー #${player.id} を保存中...`);
    try {
      const res = await fetch('/api/tournament', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-API-KEY': process.env.NEXT_PUBLIC_API_KEY || '',
        },
        credentials: 'include',
        body: JSON.stringify({
          eventName,
          patchType: 'player',
          player,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `HTTPエラー: ${res.status}`);
      }
      setStatusMessage(`✅ プレイヤー #${player.id} を保存しました`);
      setTimeout(() => setStatusMessage(''), 2500);
    } catch (e: any) {
      console.error(e);
      setStatusMessage(`⚠️ ${e.message || '保存に失敗しました'}`);
    } finally {
      setIsSaving(false);
    }
  };

  // 🟦 1試合の勝敗のみを部分更新（サーバー側の最新 winners とマージ）
  const handleSaveWinnerPatch = async (
    roundKey: 'r1' | 'r2' | 'r3' | 'final' | 'third',
    matchIndex: number,
    winnerId: number | null
  ) => {
    try {
      const res = await fetch('/api/tournament', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-API-KEY': process.env.NEXT_PUBLIC_API_KEY || '',
        },
        credentials: 'include',
        body: JSON.stringify({
          eventName,
          patchType: 'winner',
          winnerPatch: { roundKey, matchIndex, winnerId },
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `HTTPエラー: ${res.status}`);
      }
      const data = await res.json();
      if (data.winners) {
        setWinners(data.winners);
      }
      setStatusMessage('✅ 勝敗を更新しました');
      setTimeout(() => setStatusMessage(''), 2000);
    } catch (e: any) {
      console.error(e);
      setStatusMessage(`⚠️ ${e.message || '勝敗の更新に失敗しました'}`);
    }
  };

  // IDからプレイヤー取得
  const getPlayerById = (id: number | null): PlayerData | null => {
    if (id === null) return null;
    return players.find((p) => p.id === id) || null;
  };

  // 準決勝の敗者IDを取得（3位決定戦用）
  const getR3LoserId = (matchIndex: number): number | null => {
    const p1Id = winners.r2[matchIndex * 2];
    const p2Id = winners.r2[matchIndex * 2 + 1];
    const wId = winners.r3[matchIndex];
    if (p1Id === null || p2Id === null || wId === null) return null;
    return wId === p1Id ? p2Id : p1Id;
  };

  // 勝利の選択 / 解除（1試合分のみを部分更新）
  const handleSelectWinner = (
    roundKey: 'r1' | 'r2' | 'r3' | 'final' | 'third',
    matchIndex: number,
    playerId: number
  ) => {
    let nextWinnerId: number | null = playerId;

    setWinners((prev) => {
      const next: WinnersState = {
        r1: [...prev.r1],
        r2: [...prev.r2],
        r3: [...prev.r3],
        final: prev.final,
        third: prev.third,
      };

      if (roundKey === 'r1') {
        nextWinnerId = prev.r1[matchIndex] === playerId ? null : playerId;
        next.r1[matchIndex] = nextWinnerId;
        const r2Idx = Math.floor(matchIndex / 2);
        next.r2[r2Idx] = null;
        next.r3[Math.floor(r2Idx / 2)] = null;
        next.final = null;
        next.third = null;
      } else if (roundKey === 'r2') {
        nextWinnerId = prev.r2[matchIndex] === playerId ? null : playerId;
        next.r2[matchIndex] = nextWinnerId;
        next.r3[Math.floor(matchIndex / 2)] = null;
        next.final = null;
        next.third = null;
      } else if (roundKey === 'r3') {
        nextWinnerId = prev.r3[matchIndex] === playerId ? null : playerId;
        next.r3[matchIndex] = nextWinnerId;
        next.final = null;
        next.third = null;
      } else if (roundKey === 'final') {
        nextWinnerId = prev.final === playerId ? null : playerId;
        next.final = nextWinnerId;
      } else if (roundKey === 'third') {
        nextWinnerId = prev.third === playerId ? null : playerId;
        next.third = nextWinnerId;
      }

      return next;
    });

    handleSaveWinnerPatch(roundKey, matchIndex, nextWinnerId);
  };

  // 設定モードでの入力更新
  const handlePlayerChange = (
    id: number,
    field: 'name' | 'deck' | 'detail' | 'colorIndex',
    value: string | number
  ) => {
    setPlayers((prev) =>
      prev.map((p) => (p.id === id ? { ...p, [field]: value } : p))
    );
  };

  // 🎨 円マークタップで背景色を循環
  const handleColorCycle = (id: number) => {
    setPlayers((prev) =>
      prev.map((p) =>
        p.id === id
          ? { ...p, colorIndex: ((p.colorIndex ?? 0) + 1) % COLOR_CYCLE.length }
          : p
      )
    );
  };

  const handleAddEvent = () => {
    const trimmed = newEventName.trim();
    if (!trimmed) return;
    setEventList((prev) => [trimmed, ...prev.filter((ev) => ev !== trimmed)]);
    setEventName(trimmed);
    setNewEventName('');
    setPlayers(createInitialPlayers());
    setWinners(createInitialWinners());
  };

  const handleReset = () => {
    if (
      window.confirm(
        `「${eventName}」の16人分の入力内容と勝敗を初期状態にリセットしますか？\n（反映するには「シートに保存」を押してください）`
      )
    ) {
      setPlayers(createInitialPlayers());
      setWinners(createInitialWinners());
    }
  };

  // 現在のラウンドの試合一覧を組み立て
  const getCurrentMatches = (): {
    key: string;
    label: string;
    roundKey: 'r1' | 'r2' | 'r3' | 'final' | 'third';
    matchIndex: number;
    p1: PlayerData | null;
    p2: PlayerData | null;
    winnerId: number | null;
  }[] => {
    if (round === 0) {
      return Array.from({ length: 8 }, (_, i) => ({
        key: `r1-${i}`,
        label: `M${i + 1}`,
        roundKey: 'r1',
        matchIndex: i,
        p1: players[i * 2] || null,
        p2: players[i * 2 + 1] || null,
        winnerId: winners.r1[i],
      }));
    }
    if (round === 1) {
      return Array.from({ length: 4 }, (_, i) => ({
        key: `r2-${i}`,
        label: `M${i * 2 + 1} vs M${i * 2 + 2}`,
        roundKey: 'r2',
        matchIndex: i,
        p1: getPlayerById(winners.r1[i * 2]),
        p2: getPlayerById(winners.r1[i * 2 + 1]),
        winnerId: winners.r2[i],
      }));
    }
    if (round === 2) {
      return [
        {
          key: 'r3-0',
          label: 'M1・2 vs M3・4',
          roundKey: 'r3',
          matchIndex: 0,
          p1: getPlayerById(winners.r2[0]),
          p2: getPlayerById(winners.r2[1]),
          winnerId: winners.r3[0],
        },
        {
          key: 'r3-1',
          label: 'M5・6 vs M7・8',
          roundKey: 'r3',
          matchIndex: 1,
          p1: getPlayerById(winners.r2[2]),
          p2: getPlayerById(winners.r2[3]),
          winnerId: winners.r3[1],
        },
      ];
    }
    return [
      {
        key: 'final-0',
        label: '決勝戦',
        roundKey: 'final',
        matchIndex: 0,
        p1: getPlayerById(winners.r3[0]),
        p2: getPlayerById(winners.r3[1]),
        winnerId: winners.final,
      },
      {
        key: 'third-0',
        label: '3位決定戦',
        roundKey: 'third',
        matchIndex: 0,
        p1: getPlayerById(getR3LoserId(0)),
        p2: getPlayerById(getR3LoserId(1)),
        winnerId: winners.third,
      },
    ];
  };

  // 各対戦カードの下に入れる隙間（marginBottom）を計算
  const getMatchGap = (roundKey: 'r1' | 'r2' | 'r3' | 'final' | 'third', matchIndex: number): string => {
    if (roundKey === 'r1') {
      if (matchIndex === 1 || matchIndex === 5) return '14px'; // M2とM3、M6とM7の間（小さい隙間）
      if (matchIndex === 3) return '28px';                     // M4とM5の間（大きい隙間）
    }
    if (roundKey === 'r2') {
      if (matchIndex === 1) return '14px';                     // M3 vs M4 と M5 vs M6 の間（小さい隙間）
    }
    return '0px';
  };

  const currentMatches = getCurrentMatches();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingBottom: '28px' }}>
      {/* ヘッダー情報 */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: '#fff',
          padding: '10px 14px',
          borderRadius: '10px',
          border: '1px solid #e9ecef',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '11px', color: '#868e96' }}>イベント</div>
          <div
            style={{
              fontSize: '15px',
              fontWeight: 'bold',
              color: '#222',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {eventName}
          </div>
        </div>
        <button
          onClick={() => fetchTournamentData(eventName)}
          style={{
            padding: '6px 10px',
            fontSize: '12px',
            color: '#0070f3',
            backgroundColor: '#e6f0fa',
            border: 'none',
            borderRadius: '6px',
            fontWeight: 'bold',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          🔄 最新に更新
        </button>
      </div>

      {/* モード切り替えタブ */}
      <div
        style={{
          display: 'flex',
          backgroundColor: '#e9ecef',
          borderRadius: '10px',
          padding: '4px',
          gap: '4px',
        }}
      >
        <button
          onClick={() => setMode('preview')}
          style={{
            flex: 1,
            padding: '10px',
            border: 'none',
            borderRadius: '8px',
            fontSize: '14px',
            fontWeight: 'bold',
            cursor: 'pointer',
            backgroundColor: mode === 'preview' ? '#fff' : 'transparent',
            color: mode === 'preview' ? '#0070f3' : '#666',
            boxShadow: mode === 'preview' ? '0 2px 4px rgba(0,0,0,0.08)' : 'none',
          }}
        >
          プレビュー
        </button>
        <button
          onClick={() => setMode('settings')}
          style={{
            flex: 1,
            padding: '10px',
            border: 'none',
            borderRadius: '8px',
            fontSize: '14px',
            fontWeight: 'bold',
            cursor: 'pointer',
            backgroundColor: mode === 'settings' ? '#fff' : 'transparent',
            color: mode === 'settings' ? '#0070f3' : '#666',
            boxShadow: mode === 'settings' ? '0 2px 4px rgba(0,0,0,0.08)' : 'none',
          }}
        >
          設定
        </button>
      </div>

      {/* ステータスメッセージ */}
      {statusMessage && (
        <div
          style={{
            fontSize: '12px',
            fontWeight: 'bold',
            textAlign: 'center',
            padding: '8px',
            borderRadius: '8px',
            backgroundColor: statusMessage.includes('⚠️') ? '#fff5f5' : '#e6f4ea',
            color: statusMessage.includes('⚠️') ? '#d93025' : '#137333',
          }}
        >
          {statusMessage}
        </div>
      )}

      {isLoading ? (
        <div style={{ textAlign: 'center', padding: '40px 0', color: '#888', fontSize: '14px' }}>
          スプレッドシートから読み込み中...
        </div>
      ) : (
        <>
          {/* 👀 プレビューモード */}
          {mode === 'preview' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {/* ◀ ▶ ラウンド切り替えナビ */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: '#fff',
                  padding: '8px 12px',
                  borderRadius: '10px',
                  border: '1px solid #e9ecef',
                }}
              >
                <button
                  onClick={() => {
                    setRound((r) => Math.max(0, r - 1));
                    setExpandedKey(null);
                  }}
                  disabled={round === 0}
                  style={{
                    width: '36px',
                    height: '32px',
                    borderRadius: '8px',
                    border: '1px solid #dee2e6',
                    backgroundColor: round === 0 ? '#f8f9fa' : '#e6f0fa',
                    color: round === 0 ? '#adb5bd' : '#0070f3',
                    fontSize: '14px',
                    fontWeight: 'bold',
                    cursor: round === 0 ? 'not-allowed' : 'pointer',
                  }}
                >
                  ◀
                </button>
                <div style={{ fontSize: '15px', fontWeight: 'bold', color: '#222' }}>
                  {ROUND_LABELS[round]}
                </div>
                <button
                  onClick={() => {
                    setRound((r) => Math.min(3, r + 1));
                    setExpandedKey(null);
                  }}
                  disabled={round === 3}
                  style={{
                    width: '36px',
                    height: '32px',
                    borderRadius: '8px',
                    border: '1px solid #dee2e6',
                    backgroundColor: round === 3 ? '#f8f9fa' : '#e6f0fa',
                    color: round === 3 ? '#adb5bd' : '#0070f3',
                    fontSize: '14px',
                    fontWeight: 'bold',
                    cursor: round === 3 ? 'not-allowed' : 'pointer',
                  }}
                >
                  ▶
                </button>
              </div>

              {/* 試合カード一覧 */}
              {currentMatches.map((match) => (
                <div
                  key={match.key}
                  style={{
                    backgroundColor: '#fff',
                    borderRadius: '12px',
                    padding: '10px 12px',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.05)',
                    border: '1px solid #e9ecef',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    marginBottom: getMatchGap(match.roundKey, match.matchIndex),
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 'bold', color: '#868e96' }}>
                    {match.label}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {[match.p1, match.p2].map((player, slotIdx) => {
                      const slotKey = `${match.key}-${slotIdx}`;

                      // 未確定の枠は無記名の灰色
                      if (!player) {
                        return (
                          <div
                            key={slotKey}
                            style={{
                              borderRadius: '8px',
                              border: '1px dashed #ced4da',
                              backgroundColor: '#e9ecef',
                              padding: '14px 12px',
                              minHeight: '44px',
                              boxSizing: 'border-box',
                            }}
                          />
                        );
                      }

                      const isWinner = match.winnerId === player.id;
                      const isLoser = match.winnerId !== null && match.winnerId !== player.id;
                      const isExpanded = expandedKey === slotKey;
                      const color = COLOR_CYCLE[player.colorIndex ?? 0] || COLOR_CYCLE[0];

                      // 🎨 敗者（灰色）を最優先
                      const cardBg = isLoser ? '#f1f3f5' : color.bg;
                      const cardBorder = isLoser
                        ? '1px solid #e9ecef'
                        : isWinner
                        ? '2px solid #0070f3'
                        : `1px solid ${color.border}`;

                      return (
                        <div
                          key={slotKey}
                          style={{
                            borderRadius: '8px',
                            border: cardBorder,
                            backgroundColor: cardBg,
                            opacity: isLoser ? 0.55 : 1,
                            overflow: 'hidden',
                            transition: 'all 0.2s',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '6px',
                              padding: '8px 10px',
                            }}
                          >
                            {/* プレイヤー名・デッキ（タップで詳細プルダウン） */}
                            <button
                              onClick={() => setExpandedKey(isExpanded ? null : slotKey)}
                              style={{
                                flex: 1,
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                minWidth: 0,
                                background: 'none',
                                border: 'none',
                                padding: 0,
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                            >
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 'bold',
                                  color: isLoser ? '#868e96' : '#0070f3',
                                  backgroundColor: isLoser ? '#dee2e6' : 'rgba(255,255,255,0.75)',
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  flexShrink: 0,
                                }}
                              >
                                #{player.id}
                              </span>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div
                                  style={{
                                    fontSize: '14px',
                                    fontWeight: 'bold',
                                    color: isLoser ? '#6c757d' : '#222',
                                    textDecoration: isLoser ? 'line-through' : 'none',
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                  }}
                                >
                                  {player.name || '未設定'}
                                </div>
                                <div
                                  style={{
                                    fontSize: '12px',
                                    color: '#666',
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                  }}
                                >
                                  {player.deck || 'デッキ未設定'}
                                </div>
                              </div>
                            </button>

                            {/* 勝利ボタン */}
                            <button
                              onClick={() =>
                                handleSelectWinner(match.roundKey, match.matchIndex, player.id)
                              }
                              style={{
                                padding: '6px 10px',
                                fontSize: '11px',
                                fontWeight: 'bold',
                                borderRadius: '6px',
                                border: isWinner ? 'none' : '1px solid #0070f3',
                                backgroundColor: isWinner ? '#0070f3' : '#fff',
                                color: isWinner ? '#fff' : '#0070f3',
                                cursor: 'pointer',
                                flexShrink: 0,
                              }}
                            >
                              {isWinner ? '勝利 ✓' : '勝利'}
                            </button>
                          </div>

                          {/* プルダウン詳細 */}
                          {isExpanded && (
                            <div
                              style={{
                                padding: '10px 12px',
                                backgroundColor: '#fff',
                                borderTop: '1px solid #e9ecef',
                                fontSize: '13px',
                                color: player.detail ? '#333' : '#999',
                                whiteSpace: 'pre-wrap',
                                lineHeight: 1.5,
                              }}
                            >
                              {player.detail || '詳細はまだ登録されていません。'}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ⚙️ 設定モード */}
          {mode === 'settings' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div
                style={{
                  backgroundColor: '#fff',
                  borderRadius: '12px',
                  padding: '14px',
                  border: '1px solid #e9ecef',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ fontSize: '13px', fontWeight: 'bold', color: '#222' }}>
                  イベント管理
                </div>
                <select
                  value={eventName}
                  onChange={(e) => {
                    const selected = e.target.value;
                    setEventName(selected);
                    fetchTournamentData(selected);
                  }}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '8px',
                    border: '1px solid #ced4da',
                    fontSize: '14px',
                    backgroundColor: '#f8f9fa',
                  }}
                >
                  {eventList.map((ev) => (
                    <option key={ev} value={ev}>
                      {ev}
                    </option>
                  ))}
                </select>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    value={newEventName}
                    onChange={(e) => setNewEventName(e.target.value)}
                    placeholder="新しいイベント名を追加"
                    style={{
                      flex: 1,
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid #ced4da',
                      fontSize: '13px',
                    }}
                  />
                  <button
                    onClick={handleAddEvent}
                    style={{
                      padding: '8px 12px',
                      backgroundColor: '#343a40',
                      color: '#fff',
                      border: 'none',
                      borderRadius: '8px',
                      fontSize: '13px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                    }}
                  >
                    追加
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={() => handleSaveToSheet()}
                  disabled={isSaving}
                  style={{
                    flex: 1,
                    padding: '12px',
                    fontSize: '14px',
                    fontWeight: 'bold',
                    color: '#fff',
                    backgroundColor: isSaving ? '#90c2f9' : '#0070f3',
                    border: 'none',
                    borderRadius: '10px',
                    cursor: isSaving ? 'not-allowed' : 'pointer',
                  }}
                >
                  {isSaving ? '保存中...' : '💾 スプレッドシートに保存'}
                </button>
                <button
                  onClick={handleReset}
                  style={{
                    padding: '12px 14px',
                    fontSize: '13px',
                    color: '#e53e3e',
                    backgroundColor: '#fff5f5',
                    border: '1px solid #feb2b2',
                    borderRadius: '10px',
                    cursor: 'pointer',
                    fontWeight: 'bold',
                  }}
                >
                  リセット
                </button>
              </div>

              {players.map((player) => {
                const currentColor = COLOR_CYCLE[player.colorIndex ?? 0] || COLOR_CYCLE[0];
                return (
                  <div
                    key={player.id}
                    style={{
                      backgroundColor: currentColor.bg,
                      borderRadius: '12px',
                      padding: '14px',
                      border: `1px solid ${currentColor.border}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      transition: 'all 0.2s',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <div style={{ fontSize: '13px', fontWeight: 'bold', color: '#0070f3' }}>
                        プレイヤー #{player.id}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleColorCycle(player.id)}
                        title={`現在のステータスカラー: ${currentColor.name}`}
                        style={{
                          width: '22px',
                          height: '22px',
                          borderRadius: '50%',
                          cursor: 'pointer',
                          backgroundColor: currentColor.bg,
                          border: `2px solid ${currentColor.border}`,
                          boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
                          padding: 0,
                          flexShrink: 0,
                        }}
                      />
                    </div>

                    <input
                      type="text"
                      value={player.name}
                      onChange={(e) => handlePlayerChange(player.id, 'name', e.target.value)}
                      placeholder="プレイヤー名"
                      style={{
                        width: '100%',
                        padding: '10px',
                        borderRadius: '8px',
                        border: '1px solid #ced4da',
                        backgroundColor: 'rgba(255,255,255,0.85)',
                        fontSize: '14px',
                        boxSizing: 'border-box',
                      }}
                    />

                    <input
                      type="text"
                      value={player.deck}
                      onChange={(e) => handlePlayerChange(player.id, 'deck', e.target.value)}
                      placeholder="デッキ名"
                      style={{
                        width: '100%',
                        padding: '10px',
                        borderRadius: '8px',
                        border: '1px solid #ced4da',
                        backgroundColor: 'rgba(255,255,255,0.85)',
                        fontSize: '14px',
                        boxSizing: 'border-box',
                      }}
                    />

                    <textarea
                      value={player.detail}
                      onChange={(e) => handlePlayerChange(player.id, 'detail', e.target.value)}
                      placeholder="詳細（戦績、特徴、メモなど）"
                      rows={3}
                      style={{
                        width: '100%',
                        padding: '10px',
                        borderRadius: '8px',
                        border: '1px solid #ced4da',
                        backgroundColor: 'rgba(255,255,255,0.85)',
                        fontSize: '14px',
                        boxSizing: 'border-box',
                        resize: 'vertical',
                        fontFamily: 'inherit',
                      }}
                    />

                    <button
                      type="button"
                      onClick={() => handleSaveSinglePlayer(player)}
                      disabled={isSaving}
                      style={{
                        alignSelf: 'flex-end',
                        padding: '6px 12px',
                        fontSize: '12px',
                        fontWeight: 'bold',
                        color: '#0070f3',
                        backgroundColor: '#fff',
                        border: '1px solid #0070f3',
                        borderRadius: '6px',
                        cursor: isSaving ? 'not-allowed' : 'pointer',
                      }}
                    >
                      このプレイヤーのみ保存
                    </button>
                  </div>
                );
              })}

              <button
                onClick={() => handleSaveToSheet()}
                disabled={isSaving}
                style={{
                  width: '100%',
                  padding: '14px',
                  fontSize: '15px',
                  fontWeight: 'bold',
                  color: '#fff',
                  backgroundColor: isSaving ? '#90c2f9' : '#0070f3',
                  border: 'none',
                  borderRadius: '10px',
                  cursor: isSaving ? 'not-allowed' : 'pointer',
                  marginTop: '4px',
                }}
              >
                {isSaving ? '保存中...' : '💾 スプレッドシートに保存'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}