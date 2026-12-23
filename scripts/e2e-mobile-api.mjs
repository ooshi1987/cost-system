// iPhoneアプリ用API（/api/mobile/*，Bearer ログイン）のローカル通し確認（ダミーデータのみ・有料AIは呼ばない）
// 使い方: BASE_URL=http://localhost:3100 node scripts/e2e-mobile-api.mjs
// 前提: DATABASE_URL がローカルDB、SIGNUP_ENABLED=true で `next dev` が起動していること。
const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const host = new URL(BASE).hostname;
if (host !== 'localhost' && host !== '127.0.0.1') { console.error('localhost 以外には接続しません:', host); process.exit(2); }

const results = [];
function check(name, ok, detail = '') { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ← ' + detail}`); }
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), `got=${JSON.stringify(got)} want=${JSON.stringify(want)}`);
async function call(method, path, { body, token, cookie } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (cookie) headers.cookie = cookie;
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, headers: res.headers };
}
const jst = (offset = 0) => new Date(Date.now() + 9 * 3600e3 + offset * 86400e3).toISOString().slice(0, 10);
const D0 = jst(0), D1 = jst(-1);

// ── 準備: Web で店舗を登録（Cookie），2店舗目も作る ──
const email = `mobile+${Date.now()}@example.test`;
const password = 'dummy-pass-1234';
let r = await call('POST', '/api/auth/register', { body: { companyName: 'アプリ確認ダミー店', email, password } });
const cookie = r.headers.get('set-cookie')?.split(';')[0];
eq('0.1 Webで登録できる', r.status, 200);
r = await call('POST', '/api/stores', { body: { name: 'ダミー2号店' }, cookie });
eq('0.2 2店舗目を作れる', r.status, 201);
const secondStoreId = r.json?.id;

// ── 1. ログイン ──
r = await call('POST', '/api/mobile/login', { body: { email, password: 'wrong-pass' } });
eq('1.1 パスワード違いは401', r.status, 401);
r = await call('POST', '/api/mobile/login', { body: {} });
eq('1.2 空の入力は400', r.status, 400);
r = await call('POST', '/api/mobile/login', { body: { email, password } });
eq('1.3 正しければ200', r.status, 200);
check('1.4 トークンを本文で返す（Cookieは付けない）', typeof r.json?.token === 'string' && !r.headers.get('set-cookie'));
eq('1.5 役割はオーナー', r.json?.user?.role, 'tenant_admin');
eq('1.6 店舗一覧は2件', r.json?.stores?.length, 2);
let token = r.json?.token;
const firstStoreId = r.json?.store?.id;

// ── 2. トークンの扱い ──
r = await call('GET', '/api/mobile/session', { token });
eq('2.1 Bearer でログイン中の情報を取れる', [r.status, r.json?.store?.id], [200, firstStoreId]);
r = await call('GET', '/api/mobile/dashboard', { token: 'not-a-valid-token' });
check('2.2 壊れたトークンは401のJSON（ログイン画面へ飛ばさない）', r.status === 401 && r.json?.error, `status=${r.status}`);
r = await call('GET', '/api/mobile/dashboard', {});
check('2.3 トークンなしのWebからの呼び出しは従来どおりログインへ転送', r.status === 307 || r.status === 308, `status=${r.status}`);
r = await call('GET', '/api/me', { token });
eq('2.4 既存のAPIも Bearer で使える', r.status, 200);

// ── 3. 伝票（Bearer で保存）と仕入履歴 ──
const slip = {
  vendor: 'ダミー青果', submissionId: crypto.randomUUID(), allowDuplicate: false,
  receipt: { statedTotal: 1188, externalTax: 88, taxBasis: 'exclusive', documentDate: D1 },
  items: [{ name: 'ダミー玉ねぎ', quantity: 2, unit: 'kg', totalPrice: 600, type: 'food', taxRate: 8 }, { name: 'ダミー人参', quantity: 1, unit: 'kg', totalPrice: 500, type: 'food', taxRate: 8 }],
};
r = await call('POST', '/api/delivery-slips', { body: slip, token });
eq('3.1 アプリから伝票を保存できる', r.status, 200);
r = await call('POST', '/api/delivery-slips', { body: slip, token });
eq('3.2 同じ保存番号の再送は二重にならない', r.json?.alreadySaved, true);
r = await call('GET', `/api/mobile/delivery-history?month=${D1.slice(0, 7)}`, { token });
eq('3.3 仕入履歴に1枚', r.json?.slips?.length, 1);
eq('3.4 伝票の日付と合計', [r.json?.slips?.[0]?.documentDate, r.json?.slips?.[0]?.total], [D1, 1188]);
eq('3.5 明細2行（品名つき）', r.json?.slips?.[0]?.items?.map((item) => item.name).sort(), ['ダミー人参', 'ダミー玉ねぎ']);
r = await call('GET', '/api/mobile/delivery-history?month=2026-13', { token });
eq('3.6 おかしな年月は400', r.status, 400);

// ── 4. 売上締め（Bearer）とホーム・日報 ──
r = await call('POST', '/api/sales/close', { token, body: { businessDate: D0, statedTotal: 30000, customerCount: null, confirmed: true, items: [{ method: 'cash', label: '現金', amount: 20000, needsReview: false }, { method: 'cashless', label: 'クレジット', amount: 10000, needsReview: false }] } });
eq('4.1 アプリから売上締めを登録できる', r.status, 201);
r = await call('GET', '/api/mobile/dashboard', { token });
eq('4.2 ホーム: 今日の売上あり・今月の売上', [r.status, r.json?.todayHasSales, r.json?.monthlySales], [200, true, D0.slice(0, 7) === jst(0).slice(0, 7) ? 30000 : r.json?.monthlySales]);
eq('4.3 ホーム: 直近7日', r.json?.dailyRecords?.length, 7);
const [y, m] = D0.split('-').map(Number);
r = await call('GET', `/api/mobile/daily-ledger?year=${y}&month=${m}`, { token });
eq('4.4 日報: 月の売上合計', [r.status, r.json?.monthTotal?.salesTotal], [200, 30000]);
check('4.5 日報: 現金とクレジットの列', ['cash', 'cashless'].every((key) => r.json?.methodColumns?.includes(key)), JSON.stringify(r.json?.methodColumns));

// ── 5. 店舗切替 ──
r = await call('POST', '/api/mobile/session', { token, body: { storeId: 'not-my-store' } });
eq('5.1 他社の店舗には切り替えられない', r.status, 400);
r = await call('POST', '/api/mobile/session', { token, body: { storeId: secondStoreId } });
eq('5.2 2号店に切り替えると新しいトークン', [r.status, r.json?.store?.id, typeof r.json?.token], [200, secondStoreId, 'string']);
const secondToken = r.json?.token;
r = await call('GET', '/api/mobile/dashboard', { token: secondToken });
eq('5.3 2号店のホームは売上なし', r.json?.monthlySales, 0);
r = await call('GET', `/api/mobile/delivery-history?month=${D1.slice(0, 7)}`, { token: secondToken });
eq('5.4 2号店の仕入履歴は空', r.json?.slips?.length, 0);

const failed = results.filter((result) => !result.ok).length;
console.log(`\n結果: ${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
