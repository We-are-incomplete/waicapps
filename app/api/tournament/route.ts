// app/api/tournament/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { google } from 'googleapis';

const WARNING_HEADER = {
  'X-Usage-Warning': 'This API is for internal use only. Unauthorized access is prohibited.',
};
const SHEET_NAME = 'tournament';

function authenticateRequest(request: NextRequest) {
  const apiKey = request.headers.get('X-API-KEY');
  return apiKey === process.env.NEXT_PUBLIC_API_KEY;
}

function getGoogleAuth() {
  return new google.auth.JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

// 🟩 GET: イベント指定がない場合は最新のイベントを取得。指定がある場合はそのイベントを取得
export async function GET(request: NextRequest) {
  if (!authenticateRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: WARNING_HEADER });
  }

  try {
    const { searchParams } = new URL(request.url);
    const requestedEvent = searchParams.get('event'); // 指定なしの場合は null / 空文字

    const auth = getGoogleAuth();
    const sheets = google.sheets({ version: 'v4', auth });
    const spreadsheetId = process.env.SPREADSHEET_ID;

    const response = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${SHEET_NAME}!A2:G`,
    });

    const rows = response.data.values || [];

    // シートの末尾（最新）からたどってイベント一覧を作成（重複除外）
    const eventsOrder: string[] = [];
    for (let i = rows.length - 1; i >= 0; i--) {
      const ev = rows[i]?.[0];
      if (ev && !eventsOrder.includes(ev)) {
        eventsOrder.push(ev);
      }
    }

    // 取得対象のイベント名を決定（未指定なら一番新しいイベント）
    const targetEvent = requestedEvent || eventsOrder[0] || 'GP Day2';

    const players: {
      id: number;
      name: string;
      deck: string;
      detail: string;
      isEliminated: boolean;
      colorIndex: number;
    }[] = [];

    for (const row of rows) {
      const [eventName, id, name, deck, detail, isEliminated, colorIndex] = row;
      if (eventName === targetEvent) {
        players.push({
          id: Number(id) || players.length + 1,
          name: name || '',
          deck: deck || '',
          detail: detail || '',
          isEliminated: isEliminated === 'TRUE' || isEliminated === 'true',
          colorIndex: Number(colorIndex) || 0,
        });
      }
    }

    players.sort((a, b) => a.id - b.id);

    return NextResponse.json(
      {
        eventName: targetEvent,
        events: eventsOrder,
        players: players.length === 16 ? players : null,
      },
      { headers: WARNING_HEADER }
    );
  } catch (error: any) {
    console.error('GET /api/tournament Error:', error);
    return NextResponse.json(
      { error: 'データの取得に失敗しました' },
      { status: 500, headers: WARNING_HEADER }
    );
  }
}

// 🟨 POST: 同じイベント名があれば上書きし、シート末尾（最新）に配置して保存
export async function POST(request: NextRequest) {
  if (!authenticateRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: WARNING_HEADER });
  }

  try {
    const { eventName, players } = await request.json();
    const trimmedEvent = String(eventName || '').trim();
    if (!trimmedEvent || !Array.isArray(players)) {
      return NextResponse.json(
        { error: 'Invalid payload' },
        { status: 400, headers: WARNING_HEADER }
      );
    }

    const auth = getGoogleAuth();
    const sheets = google.sheets({ version: 'v4', auth });
    const spreadsheetId = process.env.SPREADSHEET_ID;

    const response = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${SHEET_NAME}!A2:G`,
    });

    const existingRows = response.data.values || [];
    // 同名イベントの古い行を除外（上書きのため）
    const otherEventRows = existingRows.filter((row) => (row[0] || '').trim() !== trimmedEvent);

    // 今回のイベントの16行を作成
    const newEventRows = players.map((p: any) => [
      trimmedEvent,
      String(p.id),
      p.name || '',
      p.deck || '',
      p.detail || '',
      p.isEliminated ? 'TRUE' : 'FALSE',
      String(p.colorIndex ?? 0),
    ]);

    // 末尾に追加することで「最新のイベント」になる
    const mergedRows = [...otherEventRows, ...newEventRows];

    await sheets.spreadsheets.values.clear({
      spreadsheetId,
      range: `${SHEET_NAME}!A2:G`,
    });

    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${SHEET_NAME}!A2`,
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        values: mergedRows,
      },
    });

    return NextResponse.json({ success: true, eventName: trimmedEvent }, { headers: WARNING_HEADER });
  } catch (error: any) {
    console.error('POST /api/tournament Error:', error);
    return NextResponse.json(
      { error: 'データの保存に失敗しました' },
      { status: 500, headers: WARNING_HEADER }
    );
  }
}