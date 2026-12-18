// ローカル開発サーバー専用の通し確認（ダミーデータのみ・有料AIは呼ばない）
// 使い方: BASE_URL=http://localhost:3100 node scripts/e2e-local-flow.mjs
// 前提: DATABASE_URL がローカルDB、SIGNUP_ENABLED=true で `next dev` が起動していること。
const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const host = new URL(BASE).hostname;
if (host !== 'localhost' && host !== '127.0.0.1') { console.error('localhost 以外には接続しません:', host); process.exit(2); }

let cookie = '';
const results = [];
async function api(method, path, body) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}
function check(name, ok, detail = '') { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ← ' + detail}`); }
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), `got=${JSON.stringify(got)} want=${JSON.stringify(want)}`);
const uuid = () => crypto.randomUUID();

const jst = (offset = 0) => new Date(Date.now() + 9 * 3600e3 + offset * 86400e3).toISOString().slice(0, 10);
const D0 = jst(0), D1 = jst(-1), D2 = jst(-2);
const month = D0.slice(0, 7);

// ── 0. 登録・ログイン ─────────────────────────
const email = `e2e+${Date.now()}@example.test`;
let r = await api('POST', '/api/auth/register', { companyName: 'E2Eダミー居酒屋', email, password: 'dummy-pass-1234' });
eq('0.1 テスト店舗を登録できる', r.status, 200);
r = await api('GET', '/api/me'); eq('0.2 ログイン状態で /api/me', r.status, 200);

// ── 1. 食材・メニュー・レシピ（ダミー） ─────────
const ing = async (b) => (await api('POST', '/api/ingredients', b)).json;
const salt = await ing({ name: 'ダミー塩', unit: 'g', costPerUnit: 0.5, type: 'seasoning' });
const menu = (await api('POST', '/api/menu-items', { name: 'ダミー唐揚げ', sellingPrice: 660, category: 'ダミー' })).json;
eq('1.1 食材・メニューを作れる', !!(salt?.id && menu?.id), true);

// ── 2. 仕入伝票（税抜明細＋外税） ─────────────
const slipBody = (over = {}) => ({
  vendor: 'ダミー商店', submissionId: uuid(),
  items: [
    { name: 'ダミー鶏もも', quantity: 2, unit: 'kg', totalPrice: 1000, type: 'food' },
    { name: 'ダミー長ネギ', quantity: 2, unit: '本', totalPrice: 718, type: 'food' },
  ],
  receipt: { statedTotal: 1855, externalTax: 137, taxBasis: 'exclusive', documentDate: D1 }, ...over,
});
const first = slipBody();
r = await api('POST', '/api/delivery-slips', first);
eq('2.1 伝票を保存できる（税抜1718＋外税137=1855）', [r.status, r.json?.success], [200, true]);
const slipId = r.json?.deliverySlipId;
r = await api('POST', '/api/delivery-slips', first);
eq('2.2 同じ保存番号の再送は二重登録にならない', [r.status, r.json?.alreadySaved], [200, true]);
r = await api('POST', '/api/delivery-slips', slipBody({ submissionId: uuid(), items: first.items, receipt: first.receipt }));
eq('2.3 同内容・別保存番号は重複警告(409)', [r.status, r.json?.code], [409, 'POSSIBLE_DUPLICATE']);
r = await api('POST', '/api/delivery-slips', slipBody({ receipt: { statedTotal: 1800, externalTax: 137, taxBasis: 'exclusive', documentDate: D1 } }));
eq('2.4 税込合計が合わない伝票は拒否(400)', r.status, 400);
r = await api('POST', '/api/delivery-slips', slipBody({ items: [{ name: 'ダミー鶏もも', quantity: 2000, unit: 'g', totalPrice: 1000 }], receipt: { statedTotal: 1000, externalTax: 0, taxBasis: 'inclusive', documentDate: D1 } }));
eq('2.5 登録済み単位(kg)と違う単位(g)は拒否(400)', r.status, 400);
r = await api('POST', '/api/delivery-slips', slipBody({ items: [{ name: 'ダミー鶏もも', quantity: 0, unit: 'kg', totalPrice: 100 }], receipt: { statedTotal: 100, externalTax: 0, taxBasis: 'inclusive' } }));
eq('2.6 数量0は拒否(400)', r.status, 400);
r = await api('POST', '/api/delivery-slips', slipBody({ items: [{ name: '', quantity: 1, unit: 'kg', totalPrice: 100 }] }));
eq('2.7 品名が空欄は拒否(400)', r.status, 400);

let ings = (await api('GET', '/api/ingredients')).json;
const chicken = ings.find((i) => i.name === 'ダミー鶏もも');
eq('2.8 単価＝金額÷数量（鶏もも 500円/kg・仕入連動）', [chicken?.costPerUnit, chicken?.priceSource, chicken?.unit], [500, 'delivery', 'kg']);

r = await api('POST', '/api/delivery-slips', slipBody({ items: [{ name: 'ダミー鶏もも', quantity: 1, unit: 'kg', totalPrice: 900 }], receipt: { statedTotal: 900, externalTax: 0, taxBasis: 'inclusive', documentDate: D2 } }));
eq('2.9 古い日付の伝票は食材単価を上書きしない', [r.status, r.json?.priceNotUpdated], [200, ['ダミー鶏もも']]);
ings = (await api('GET', '/api/ingredients')).json;
eq('2.10 鶏もも単価は500のまま', ings.find((i) => i.name === 'ダミー鶏もも')?.costPerUnit, 500);

r = await api('POST', '/api/delivery-slips', slipBody({ items: [{ name: 'ダミーおまけ', quantity: 1, unit: '個', totalPrice: 0 }], receipt: { statedTotal: 0, externalTax: 0, taxBasis: 'inclusive', documentDate: D1 } }));
ings = (await api('GET', '/api/ingredients')).json;
const freebie = ings.find((i) => i.name === 'ダミーおまけ');
check('2.11 0円明細で「仕入連動・0円」の食材ができない（単価未設定として扱う）', !freebie || freebie.priceSource !== 'delivery', JSON.stringify({ costPerUnit: freebie?.costPerUnit, priceSource: freebie?.priceSource }));

// 伝票→経費の自動連動
let tx = (await api('GET', `/api/transactions?from=${D2}&to=${D0}&type=expense`)).json;
const dx = tx.transactions.filter((t) => t.source === 'delivery_slip_v1');
eq('2.12 伝票ごとに経費が1件ずつ自動作成される（3伝票）', dx.length, 3);
eq('2.13 税込合計1855が経費として入り、日付は原本の伝票日', [dx.find((t) => t.id === `dx1_${slipId}`)?.amount, dx.find((t) => t.id === `dx1_${slipId}`)?.date?.slice(0, 10)], [1855, D1]);

// 明細修正 → 単価・経費が追従
const slipDetail = (await api('GET', '/api/delivery-slips')).json.find((s) => s.id === slipId);
const negi = slipDetail.deliveryItems.find((i) => i.ingredient.name === 'ダミー長ネギ');
r = await api('PUT', `/api/delivery-slips/items/${negi.id}`, { quantity: 2, totalPrice: 720, expectedQuantity: 2, expectedTotalPrice: 718 });
eq('2.14 明細金額の修正ができ、最新伝票なので単価も更新', [r.status, r.json?.priceUpdated], [200, true]);
r = await api('PUT', `/api/delivery-slips/items/${negi.id}`, { quantity: 2, totalPrice: 730, expectedQuantity: 2, expectedTotalPrice: 718 });
eq('2.15 古い画面からの修正は競合(409)', r.status, 409);
r = await api('PUT', `/api/delivery-slips/items/${negi.id}`, { quantity: 0, totalPrice: 730, expectedQuantity: 2, expectedTotalPrice: 720 });
eq('2.16 修正で数量0は拒否(400)', r.status, 400);

// ── 3. 経費の手入力 ─────────────────────────
const cats = (await api('GET', '/api/categories')).json;
const supplies = (Array.isArray(cats) ? cats : cats.categories)?.find((c) => c.name === '消耗品費');
r = await api('POST', '/api/transactions', { type: 'expense', date: D1, amount: 1200, categoryId: supplies?.id, vendor: 'ダミー100均', method: 'cash' });
eq('3.1 経費（消耗品・現金）を手入力できる', r.status, 201);
r = await api('POST', '/api/transactions', { type: 'expense', date: D1, amount: '', method: 'cash' });
eq('3.2 金額が空欄の経費は拒否(400)', r.status, 400);
r = await api('POST', '/api/transactions', { type: 'expense', date: D1, amount: -5 });
eq('3.3 負の金額は拒否(400)', r.status, 400);
r = await api('POST', '/api/transactions', { type: 'expense', date: D1, amount: 100, statedTotal: '' });
const r34Created = r.status === 201;
check('3.4 レシート合計が空欄でも500にならない', r.status < 500, `status=${r.status}`);
r = await api('POST', '/api/transactions', { type: 'expense', date: D1, amount: 100, statedTotal: 'abc' });
check('3.4b レシート合計が数字でなければ拒否(400)', r.status === 400, `status=${r.status}`);
r = await api('POST', '/api/transactions', { type: 'expense', date: D1, amount: 100, method: 'bitcoin' });
check('3.5 支払方法が不正な値は拒否される', r.status === 400, `status=${r.status}`);

// ── 4. 売上締め ─────────────────────────────
const closing = (over = {}) => ({
  businessDate: D1, statedTotal: 50000, customerCount: 20, confirmed: true,
  items: [{ method: 'cash', label: '現金', amount: 30000, needsReview: false }, { method: 'cashless', label: 'クレジット', amount: 20000, needsReview: false }], ...over,
});
r = await api('POST', '/api/sales/close', closing());
eq('4.1 売上締めを保存できる（合計一致）', [r.status, r.json?.status, r.json?.needsReview, r.json?.difference], [201, 'saved', false, 0]);
r = await api('POST', '/api/sales/close', closing());
eq('4.2 同じ内容の再送は二重登録にならない(200)', [r.status, r.json?.status], [200, 'already-saved']);
r = await api('POST', '/api/sales/close', closing({ statedTotal: 51000 }));
eq('4.3 同じ営業日に別内容は拒否(409)', r.status, 409);
r = await api('POST', '/api/transactions', { type: 'sale', date: D1, amount: 999, method: 'cash' });
eq('4.4 締め済みの日に売上の手入力は拒否(409)', r.status, 409);
r = await api('POST', '/api/sales/close', closing({ businessDate: D2, statedTotal: 40500, items: [{ method: 'cash', label: '現金', amount: 25000, needsReview: false }, { method: 'cashless', label: 'クレジット', amount: 15000, needsReview: false }] }));
eq('4.5 内訳との差額がある締めは保存できるが要確認になる', [r.status, r.json?.needsReview, r.json?.difference], [201, true, 500]);
const tomorrow = jst(1);
r = await api('POST', '/api/sales/close', closing({ businessDate: tomorrow }));
eq('4.6 未来の営業日は拒否(400)', r.status, 400);
r = await api('POST', '/api/sales/close', closing({ businessDate: jst(-3), statedTotal: 0, customerCount: null, items: [{ method: 'cash', label: '現金', amount: 0, needsReview: false }] }));
eq('4.7 売上0円・客数空欄の日（定休日）も締められる', r.status, 201);
r = await api('POST', '/api/sales/close', closing({ businessDate: jst(-4), statedTotal: null }));
eq('4.8 売上合計が空欄は拒否(400)', r.status, 400);
r = await api('GET', `/api/sales/close?month=${month}`);
eq('4.9 売上締め履歴（今月）に3件', r.json?.closings?.length, 3);

// ── 5. 集計の整合（日次集計表・ダッシュボード・取引サマリ） ─
const sumSales = 50000 + 40000; // D1 + D2（D3 の0円は加算されない）
tx = (await api('GET', `/api/transactions?from=${jst(-5)}&to=${D0}`)).json;
eq('5.1 取引サマリの売上合計＝締めの合計(90000)', tx.summary.salesTotal, sumSales);
const expectedExpense = 1855 + 900 + 0 + 1200 + (r34Created ? 100 : 0); // 伝票3枚(うち0円1枚)＋消耗品＋3.4の100円
const expTotal = tx.transactions.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
eq('5.2 経費合計 ＝ 伝票由来＋手入力（二重計上なし）', expTotal, expectedExpense);
const stats = (await api('GET', '/api/dashboard/stats')).json;
eq('5.3 ダッシュボードの月間売上は当月分のみ（締め済み売上と一致）', stats.monthSalesTotal, (await api('GET', `/api/transactions?from=${month}-01&to=${D0}&type=sale`)).json.summary.salesTotal);
const page = await fetch(`${BASE}/daily-ledger?year=${month.slice(0, 4)}&month=${Number(month.slice(5))}`, { headers: { cookie } });
const html = await page.text();
eq('5.4 日次集計表ページが表示できる', page.status, 200);
const plain = html.replace(/\\"/g, '"');
const mt = plain.match(/"monthTotal":\{[^]*?"salesTotal":(\d+(?:\.\d+)?)/);
const mx = plain.match(/"monthTotal":\{[^]*?"expenseTotal":(\d+(?:\.\d+)?)/);
eq('5.5 日次集計表の月合計 売上/経費＝取引の合計', [mt ? Number(mt[1]) : null, mx ? Number(mx[1]) : null], [stats.monthSalesTotal, stats.monthExpenseTotal]);

// 小口現金: 現金の売上締め(30000+25000)−現金の経費(1200)。仕入伝票は method=other で混ざらない
const pc = (await api('GET', '/api/petty-cash')).json;
const cashSales = tx.transactions.filter((t) => t.type === 'sale' && t.method === 'cash').reduce((s, t) => s + t.amount, 0);
const cashExp = tx.transactions.filter((t) => t.type === 'expense' && t.method === 'cash').reduce((s, t) => s + t.amount, 0);
eq('5.6 小口現金の帳簿残高＝現金売上−現金経費', pc.bookBalance, cashSales - cashExp);
r = await api('POST', '/api/petty-cash', { actualBalance: pc.bookBalance - 300, memo: 'E2E' });
eq('5.7 実残高を記録すると差額が出る', [r.status, r.json?.difference], [201, -300]);
r = await api('POST', '/api/petty-cash', { actualBalance: '' });
eq('5.8 実残高が空欄は拒否(400)', r.status, 400);

// ── 6. 原価（ダミーレシピ） ─────────────────
const rec = (qty) => api('POST', '/api/recipes', { menuItemId: menu.id, ingredientId: chicken.id, quantity: qty });
r = await rec('0.15'); eq('6.1 レシピ追加（鶏もも 0.15kg）', r.status, 201);
const rep = (await api('GET', '/api/reports')).json;
const mp = rep.menuProfits.find((m) => m.name === 'ダミー唐揚げ');
eq('6.2 原価＝500円/kg×0.15kg＝75円、原価率12.5%（販売660円は税込→税抜600円で計算）', [mp?.costPrice, mp?.costRate], [75, 12.5]);
const stats2 = (await api('GET', '/api/dashboard/stats')).json;
eq('6.3 ダッシュボード平均原価率（13に丸め）', stats2.avgCostRate, 13);
r = await api('POST', '/api/recipes', { menuItemId: menu.id, ingredientId: salt.id, quantity: '' });
check('6.4 分量が空欄のレシピは拒否(400)で500にならない', r.status === 400, `status=${r.status}`);
r = await api('POST', '/api/recipes', { menuItemId: menu.id, ingredientId: salt.id, quantity: '-5' });
check('6.5 分量が負のレシピは拒否される', r.status === 400, `status=${r.status}`);
r = await api('POST', '/api/recipes', { menuItemId: menu.id, ingredientId: salt.id, quantity: '12abc' });
check('6.5b 分量「12abc」は拒否される（12として保存しない）', r.status === 400, `status=${r.status}`);
r = await api('POST', '/api/recipes', { menuItemId: menu.id, ingredientId: salt.id, quantity: '3.5' });
eq('6.5c 分量の文字列数値("3.5")は受け付ける', r.status, 201);
const recId = r.json?.id;
r = await api('PUT', `/api/recipes/${recId}`, { quantity: '-1' });
check('6.5d 分量の更新で負の値は拒否される', r.status === 400, `status=${r.status}`);
r = await api('POST', '/api/recipes', { menuItemId: menu.id, ingredientId: salt.id, quantity: 'abc' });
check('6.6 分量が数字でない場合も500にならない', r.status === 400, `status=${r.status}`);

// 単位換算: 鶏もも は伝票の kg で登録（500円/kg）。レシピは g で入れても kg に換算して計算する
r = await api('POST', '/api/menu-items', { name: 'ダミー換算', sellingPrice: 550 });
eq('6.7 換算確認用メニュー作成', r.status, 201);
const convMenu = r.json;
r = await api('POST', '/api/recipes', { menuItemId: convMenu.id, ingredientId: chicken.id, quantity: 150, unit: 'グラム' });
eq('6.8 鶏もも 150g（グラム表記）を追加でき、単位は g で保存', [r.status, r.json?.unit], [201, 'g']);
const convRecId = r.json?.id;
let convMp = (await api('GET', '/api/reports')).json.menuProfits.find((m) => m.name === 'ダミー換算');
eq('6.9 150g は 0.15kg に換算: 原価75円・原価率15%（税込550円＝税抜500円）（150kg＝75,000円にならない）', [convMp?.costPrice, convMp?.costRate], [75, 15]);
r = await api('POST', '/api/recipes', { menuItemId: menu.id, ingredientId: chicken.id, quantity: 1, unit: '個' });
check('6.10 kg の食材に「個」は換算できないので拒否(400)', r.status === 400, `status=${r.status}`);
r = await api('PUT', `/api/recipes/${convRecId}`, { quantity: 0.15, unit: 'kg' });
eq('6.11 単位を kg に変えて 0.15 に更新', [r.status, r.json?.unit], [200, 'kg']);
convMp = (await api('GET', '/api/reports')).json.menuProfits.find((m) => m.name === 'ダミー換算');
eq('6.12 kg 0.15 でも原価75円', convMp?.costPrice, 75);
r = await api('PUT', `/api/recipes/${convRecId}`, { quantity: 150, unit: 'ml' });
check('6.13 重さの食材を ml に変える更新は拒否(400)', r.status === 400, `status=${r.status}`);

// ── 7. その他の入力（食材・メニュー・小口現金） ──
r = await api('POST', '/api/ingredients', { name: 'ダミー空欄単価', unit: 'g', costPerUnit: '' });
check('7.1 食材の単価が空欄は拒否(400)', r.status === 400, `status=${r.status}`);
r = await api('POST', '/api/ingredients', { name: 'ダミー負単価', unit: 'g', costPerUnit: -1 });
check('7.2 食材の単価が負は拒否(400)', r.status === 400, `status=${r.status}`);
r = await api('POST', '/api/ingredients', { name: 'ダミー無料', unit: 'g', costPerUnit: 0 });
eq('7.3 単価0の食材は「未設定」として登録できる', [r.status, r.json?.priceSource], [201, 'unset']);
r = await api('POST', '/api/menu-items', { name: 'ダミー負価格', sellingPrice: -500 });
check('7.4 メニューの販売価格が負は拒否(400)', r.status === 400, `status=${r.status}`);
r = await api('POST', '/api/menu-items', { name: 'ダミー文字価格', sellingPrice: 'abc' });
check('7.5 メニューの販売価格が数字でなければ拒否(400)', r.status === 400, `status=${r.status}`);
r = await api('POST', '/api/petty-cash', { actualBalance: '12abc' });
check('7.6 実残高「12abc」は拒否(400)', r.status === 400, `status=${r.status}`);

// ── 8. 二重送信（連打・通信再試行）と店舗間の分離 ──
const D5 = jst(-6);
const burst = await Promise.all(Array.from({ length: 6 }, () => api('POST', '/api/sales/close', closing({ businessDate: D5 }))));
const saved = burst.filter((x) => x.json?.status === 'saved').length, already = burst.filter((x) => x.json?.status === 'already-saved').length;
check('8.1 売上締めを6並列で送っても1回分だけ登録される', saved === 1 && saved + already === 6 && burst.every((x) => x.status < 400), JSON.stringify(burst.map((x) => x.status)));
const hist = (await api('GET', `/api/sales/close?month=${D5.slice(0, 7)}`)).json.closings.filter((c) => c.date === D5);
eq('8.2 該当営業日の締めは1件・合計5万円', [hist.length, hist[0]?.itemsTotal], [1, 50000]);
const sid = uuid(); const sb = slipBody({ submissionId: sid, items: [{ name: 'ダミー並列', quantity: 1, unit: '個', totalPrice: 300 }], receipt: { statedTotal: 300, externalTax: 0, taxBasis: 'inclusive', documentDate: D1 } });
const sburst = await Promise.all(Array.from({ length: 6 }, () => api('POST', '/api/delivery-slips', sb)));
check('8.3 同じ保存番号の伝票を6並列で送っても1枚だけ', sburst.every((x) => x.status === 200) && new Set(sburst.map((x) => x.json?.deliverySlipId)).size === 1, JSON.stringify(sburst.map((x) => [x.status, x.json?.error])));
const dxs = (await api('GET', `/api/transactions?from=${D1}&to=${D1}&type=expense`)).json.transactions.filter((t) => t.id === `dx1_${sburst[0].json?.deliverySlipId}`);
eq('8.4 その伝票の経費も1件', dxs.length, 1);

const mine = cookie;
cookie = '';
r = await api('POST', '/api/auth/register', { companyName: '別店ダミー', email: `other+${Date.now()}@example.test`, password: 'dummy-pass-1234' });
const other = (await api('GET', `/api/transactions?from=${jst(-30)}&to=${D0}`)).json;
eq('8.5 別の店舗からは他店の取引が見えない', other.transactions.length, 0);
const otherStats = (await api('GET', '/api/dashboard/stats')).json;
eq('8.6 別の店舗の月間売上は0', otherStats.monthSalesTotal, 0);
r = await api('PUT', `/api/delivery-slips/items/${negi.id}`, { quantity: 2, totalPrice: 1, expectedQuantity: 2, expectedTotalPrice: 720 });
eq('8.7 他店の伝票明細は更新できない(404)', r.status, 404);
r = await api('POST', '/api/recipes', { menuItemId: menu.id, ingredientId: salt.id, quantity: 1 });
eq('8.8 他店のメニュー・食材ではレシピを作れない(404)', r.status, 404);
cookie = mine;

// ── 9. 税抜でそろえる（明細の税率・税込明細の割り戻し） ──
const near = (x) => (typeof x === 'number' ? Math.round(x * 100) / 100 : x);
const ingBy = async (name) => (await api('GET', '/api/ingredients')).json.find((i) => i.name === name);
r = await api('POST', '/api/delivery-slips', slipBody({
  items: [
    { name: 'ダミー豚バラ', quantity: 1, unit: 'kg', totalPrice: 1080, type: 'food', taxRate: 8 },
    { name: 'ダミー料理酒', quantity: 1, unit: '本', totalPrice: 1100, type: 'food', taxRate: 10 },
  ],
  receipt: { statedTotal: 2180, externalTax: 0, taxBasis: 'inclusive', documentDate: D0 },
}));
eq('9.1 税込明細の伝票（8%と10%の行）を保存できる', [r.status, r.json?.success], [200, true]);
eq('9.2 税込1,080円・8% → 食材単価は税抜1,000円/kg', near((await ingBy('ダミー豚バラ'))?.costPerUnit), 1000);
eq('9.3 税込1,100円・10%（料理酒） → 税抜1,000円/本', near((await ingBy('ダミー料理酒'))?.costPerUnit), 1000);
const slipsNow = (await api('GET', '/api/delivery-slips')).json;
const porkLine = slipsNow.flatMap((s) => s.deliveryItems ?? []).find((i) => i.ingredient?.name === 'ダミー豚バラ' || i.name === 'ダミー豚バラ');
eq('9.4 明細に税率8%・税込が記録される', [porkLine?.taxRate, porkLine?.priceIncludesTax], [8, true]);
r = await api('POST', '/api/delivery-slips', slipBody({
  items: [{ name: 'ダミー生姜', quantity: 1, unit: '個', totalPrice: 200 }, { name: 'ダミー醤油', quantity: 1, unit: '本', totalPrice: 540 }],
  receipt: { statedTotal: 756, externalTax: 16, taxBasis: 'mixed', documentDate: D0 },
}));
eq('9.5 税抜・税込混在で明細ごとの区分が無い伝票は拒否(400)', r.status, 400);
r = await api('POST', '/api/delivery-slips', slipBody({
  items: [
    { name: 'ダミー生姜', quantity: 1, unit: '個', totalPrice: 200, taxRate: 8, priceIncludesTax: false },
    { name: 'ダミー醤油', quantity: 1, unit: '本', totalPrice: 540, taxRate: 8, priceIncludesTax: true },
  ],
  receipt: { statedTotal: 756, externalTax: 16, taxBasis: 'mixed', documentDate: D0 },
}));
eq('9.6 混在伝票は明細ごとに区分を付ければ保存できる', [r.status, r.json?.success], [200, true]);
eq('9.7 混在: 税抜200円はそのまま、税込540円は税抜500円', [near((await ingBy('ダミー生姜'))?.costPerUnit), near((await ingBy('ダミー醤油'))?.costPerUnit)], [200, 500]);
r = await api('POST', '/api/delivery-slips', slipBody({ items: [{ name: 'ダミー牛すじ', quantity: 1, unit: 'kg', totalPrice: 1000, taxRate: 7 }], receipt: { statedTotal: 1080, externalTax: 80, taxBasis: 'exclusive', documentDate: D0 } }));
eq('9.8 税率が8%・10%以外は拒否(400)', r.status, 400);
r = await api('POST', '/api/delivery-slips', { vendor: 'ダミー商店', submissionId: uuid(), items: [{ name: 'ダミー牛すじ', quantity: 1, unit: 'kg', totalPrice: 1000 }] });
eq('9.9 税込合計・税区分の無い伝票は拒否(400)', r.status, 400);
r = await api('POST', '/api/delivery-slips', slipBody({ items: [{ name: 'ダミー牛すじ', quantity: 1, unit: 'kg', totalPrice: 1080, taxRate: 8 }], receipt: { statedTotal: 1166, externalTax: 86, taxBasis: 'exclusive', documentDate: D0 } }));
const sujiSlipId = r.json?.deliverySlipId;
eq('9.10 税抜明細として保存すると牛すじは1,080円/kg', [r.status, near((await ingBy('ダミー牛すじ'))?.costPerUnit)], [200, 1080]);
const sujiSlip = (await api('GET', '/api/delivery-slips')).json.find((s) => s.id === sujiSlipId);
r = await api('PUT', `/api/delivery-slips/${sujiSlipId}`, { statedTotal: 1080, externalTax: 0, taxBasis: 'inclusive', expectedRaw: sujiSlip?.ocrRawData, confirmed: true });
eq('9.11 税区分を「税込明細」に直すと食材単価も税抜1,000円/kgに引き直す', [r.status, near((await ingBy('ダミー牛すじ'))?.costPerUnit)], [200, 1000]);
const sujiLine = (await api('GET', '/api/delivery-slips')).json.find((s) => s.id === sujiSlipId)?.deliveryItems?.[0];
r = await api('PUT', `/api/delivery-slips/items/${sujiLine?.id}`, { quantity: 1, totalPrice: 1080, priceIncludesTax: false, expectedQuantity: 1, expectedTotalPrice: 1080 });
eq('9.12 伝票全体が税込明細なら明細だけ税抜には変えられない(400)', r.status, 400);
r = await api('PUT', `/api/delivery-slips/items/${sujiLine?.id}`, { quantity: 1, totalPrice: 1100, taxRate: 10, expectedQuantity: 1, expectedTotalPrice: 1080 });
eq('9.13 明細の税率を10%に直すと 1,100円 → 税抜1,000円/kg', [r.status, near((await ingBy('ダミー牛すじ'))?.costPerUnit)], [200, 1000]);
const taxMenu = (await api('POST', '/api/menu-items', { name: 'ダミー税込メニュー', sellingPrice: 1100 })).json;
const pork = await ingBy('ダミー豚バラ');
await api('POST', '/api/recipes', { menuItemId: taxMenu.id, ingredientId: pork.id, quantity: 0.3 });
const taxMp = (await api('GET', '/api/reports')).json.menuProfits.find((m) => m.name === 'ダミー税込メニュー');
eq('9.14 税込1,100円・原価300円 → 原価率30%（税抜1,000円で計算）', [near(taxMp?.costPrice), taxMp?.costRate], [300, 30]);

const failed = results.filter((x) => !x.ok);
console.log(`\n結果: ${results.length - failed.length}/${results.length} PASS`);
process.exit(failed.length ? 1 : 0);
