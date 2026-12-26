// 🟦 PATCH: 複数人の同時編集に備え、編集箇所（1プレイヤー分、または1試合の勝敗）のみを上書き
export async function PATCH(request: NextRequest) {
  if (!authenticateRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: WARNING_HEADER });
  }

  try {
    const body = await request.json();
    const { eventName, patchType, player, winnerPatch } = body;
    const trimmedEvent = String(eventName || '').trim();

    if (!trimmedEvent || !patchType) {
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
      range: `${SHEET_NAME}!A2:H`,
    });

    const rows = response.data.values || [];

    // ─── ① 1プレイヤー分のみピンポイント更新 ───
    if (patchType === 'player' && player) {
      const targetRowIndex = rows.findIndex(
        (row) =>
          (row[0] || '').trim() === trimmedEvent &&
          Number(row[1]) === Number(player.id)
      );

      if (targetRowIndex === -1) {
        return NextResponse.json(
          { error: '対象のプレイヤー行が見つかりません（先にイベントを保存してください）' },
          { status: 404, headers: WARNING_HEADER }
        );
      }

      const sheetRow = targetRowIndex + 2; // A2スタートのため +2

      // 名前・デッキ・詳細（C〜E列）と色（G列）のみ更新。H列の勝敗や他プレイヤー行は触らない
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: 'USER_ENTERED',
          data: [
            {
              range: `${SHEET_NAME}!C${sheetRow}:E${sheetRow}`,
              values: [[player.name || '', player.deck || '', player.detail || '']],
            },
            {
              range: `${SHEET_NAME}!G${sheetRow}`,
              values: [[String(player.colorIndex ?? 0)]],
            },
          ],
        },
      });

      return NextResponse.json({ success: true }, { headers: WARNING_HEADER });
    }

    // ─── ② 1試合の勝敗のみピンポイント更新 ───
    if (patchType === 'winner' && winnerPatch) {
      // イベントの先頭行（id === 1 の行、または最初にヒットした行）を特定
      const targetRowIndex = rows.findIndex(
        (row) => (row[0] || '').trim() === trimmedEvent
      );

      if (targetRowIndex === -1) {
        return NextResponse.json(
          { error: '対象のイベントが見つかりません（先にイベントを保存してください）' },
          { status: 404, headers: WARNING_HEADER }
        );
      }

      const sheetRow = targetRowIndex + 2;
      const currentWinnersJson = rows[targetRowIndex]?.[7];
      let latestWinners = {
        r1: Array(8).fill(null) as (number | null)[],
        r2: Array(4).fill(null) as (number | null)[],
        r3: Array(2).fill(null) as (number | null)[],
        final: null as number | null,
        third: null as number | null,
      };

      if (currentWinnersJson) {
        try {
          const parsed = JSON.parse(currentWinnersJson);
          latestWinners = {
            r1: Array.isArray(parsed.r1) ? [...parsed.r1] : Array(8).fill(null),
            r2: Array.isArray(parsed.r2) ? [...parsed.r2] : Array(4).fill(null),
            r3: Array.isArray(parsed.r3) ? [...parsed.r3] : Array(2).fill(null),
            final: parsed.final ?? null,
            third: parsed.third ?? null,
          };
        } catch {
          // パース失敗時は初期状態から上書き
        }
      }

      // 該当する1試合分だけを最新データへマージし、影響する下位ラウンドのみクリア
      const { roundKey, matchIndex, winnerId } = winnerPatch;
      if (roundKey === 'r1') {
        latestWinners.r1[matchIndex] = winnerId;
        const r2Idx = Math.floor(matchIndex / 2);
        latestWinners.r2[r2Idx] = null;
        const r3Idx = Math.floor(r2Idx / 2);
        latestWinners.r3[r3Idx] = null;
        latestWinners.final = null;
        latestWinners.third = null;
      } else if (roundKey === 'r2') {
        latestWinners.r2[matchIndex] = winnerId;
        const r3Idx = Math.floor(matchIndex / 2);
        latestWinners.r3[r3Idx] = null;
        latestWinners.final = null;
        latestWinners.third = null;
      } else if (roundKey === 'r3') {
        latestWinners.r3[matchIndex] = winnerId;
        latestWinners.final = null;
        latestWinners.third = null;
      } else if (roundKey === 'final') {
        latestWinners.final = winnerId;
      } else if (roundKey === 'third') {
        latestWinners.third = winnerId;
      }

      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `${SHEET_NAME}!H${sheetRow}`,
        valueInputOption: 'USER_ENTERED',
        requestBody: {
          values: [[JSON.stringify(latestWinners)]],
        },
      });

      return NextResponse.json(
        { success: true, winners: latestWinners },
        { headers: WARNING_HEADER }
      );
    }

    return NextResponse.json({ error: 'Invalid patchType' }, { status: 400, headers: WARNING_HEADER });
  } catch (error: any) {
    console.error('PATCH /api/tournament Error:', error);
    return NextResponse.json(
      { error: 'データの部分更新に失敗しました' },
      { status: 500, headers: WARNING_HEADER }
    );
  }
}