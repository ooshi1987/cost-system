// App Store 審査用のデモ店舗を作る（ダミーデータのみ）。
// 既定は下見（何も書き込まない）。--apply で作成する。本番に対して --apply するのは運営者の了承後だけ。
//
// 使い方:
//   DATABASE_URL=... BASE_URL=https://cost-system.app REVIEW_EMAIL=... REVIEW_PASSWORD=... node scripts/create-review-demo.mjs [--apply]
//   - REVIEW_PASSWORD は画面に表示しない。8文字以上。
//   - BASE_URL のアプリと DATABASE_URL は同じ DB を指していること。
//
// 作るもの: テナント「Costra審査用デモ店」（free・社内扱いなし）＋店舗「デモ本店」＋オーナー1人，
//           今月のダミー伝票3枚と売上締め3日分（アプリの API 経由で保存するので，本物の保存と同じ検証を通る）。
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const apply = process.argv.includes('--apply');
const BASE = process.env.BASE_URL;
const email = process.env.REVIEW_EMAIL?.trim();
const password = process.env.REVIEW_PASSWORD;
const TENANT_NAME = 'Costra審査用デモ店';
const STORE_NAME = 'デモ本店';

function fail(message) { console.error(message); process.exit(2); }
if (!process.env.DATABASE_URL) fail('DATABASE_URL がありません');
if (!BASE) fail('BASE_URL がありません');
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('REVIEW_EMAIL を確認してください');
if (!password || password.length < 8) fail('REVIEW_PASSWORD は8文字以上にしてください');

const dbHost = new URL(process.env.DATABASE_URL).hostname;
const jst = (offset = 0) => new Date(Date.now() + 9 * 3600e3 + offset * 86400e3).toISOString().slice(0, 10);
const today = jst(0);
const month = today.slice(0, 7);
// 今月の日付だけ使う（月初でも今月に収まるように）
const day = (n) => { const d = Math.max(1, Number(today.slice(8, 10)) - n); return `${month}-${String(d).padStart(2, '0')}`; };

const slips = [
  { vendor: 'デモ青果', date: day(2), items: [['玉ねぎ', 5, 'kg', 1000], ['人参', 3, 'kg', 900], ['キャベツ', 4, '個', 800]], tax: 216 },
  { vendor: 'デモ精肉', date: day(1), items: [['鶏もも肉', 4, 'kg', 4800], ['豚バラ肉', 2, 'kg', 3200]], tax: 640 },
  { vendor: 'デモ酒販', date: day(0), items: [['生ビール樽', 1, '本', 12000]], tax: 1200, rate: 10 },
];
const closings = [
  { date: day(2), items: [['cash', '現金', 48000], ['cashless', 'クレジット', 62000]], customers: 41 },
  { date: day(1), items: [['cash', '現金', 39500], ['cashless', 'クレジット', 71200], ['transfer', 'QR決済', 8300]], customers: 46 },
];
if (day(0) !== day(1)) closings.push({ date: day(0), items: [['cash', '現金', 52000], ['cashless', 'クレジット', 58000]], customers: 44 });

const prisma = new PrismaClient();
try {
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  const tenantExists = await prisma.tenant.findUnique({ where: { email }, select: { id: true } });
  console.log(`接続先DBのホスト: ${dbHost}`);
  console.log(`アプリ: ${BASE}`);
  console.log(`作るもの: テナント「${TENANT_NAME}」/ 店舗「${STORE_NAME}」/ オーナー ${email}`);
  console.log(`ダミー伝票 ${slips.length}枚（${slips.map((s) => s.date).join(', ')}），売上締め ${closings.length}日分`);
  if (existing || tenantExists) fail('このメールアドレスはすでに使われています。何もしていません。');
  if (!apply) { console.log('\n下見のみです（書き込みなし）。作るときは --apply を付けてください。'); process.exit(0); }

  const passwordHash = await bcrypt.hash(password, 12);
  const tenant = await prisma.tenant.create({
    data: {
      name: TENANT_NAME, email, plan: 'free', isInternal: false,
      users: { create: { email, passwordHash, name: TENANT_NAME, role: 'tenant_admin' } },
      stores: { create: { name: STORE_NAME } },
    },
    select: { id: true },
  });
  console.log(`作成: テナント ${tenant.id.slice(0, 8)}…`);

  const post = async (path, body, token) => {
    const res = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${path} ${res.status} ${json?.error ?? ''}`);
    return json;
  };
  const { token } = await post('/api/mobile/login', { email, password });
  for (const slip of slips) {
    const rate = slip.rate ?? 8;
    const items = slip.items.map(([name, quantity, unit, totalPrice]) => ({ name, quantity, unit, totalPrice, type: 'food', taxRate: rate }));
    const subtotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
    await post('/api/delivery-slips', {
      vendor: slip.vendor, submissionId: crypto.randomUUID(), allowDuplicate: false,
      receipt: { statedTotal: subtotal + slip.tax, externalTax: slip.tax, taxBasis: 'exclusive', documentDate: slip.date },
      items,
    }, token);
  }
  for (const closing of closings) {
    const items = closing.items.map(([method, label, amount]) => ({ method, label, amount, needsReview: false }));
    await post('/api/sales/close', {
      businessDate: closing.date, statedTotal: items.reduce((sum, item) => sum + item.amount, 0),
      customerCount: closing.customers, confirmed: true, items,
    }, token);
  }
  console.log(`保存: 伝票 ${slips.length}枚，売上締め ${closings.length}日分。審査用のログインで確認してください。`);
} catch (error) {
  console.error('失敗:', error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
