/* eslint-disable @typescript-eslint/no-require-imports -- Node.jsで直接実行するCommonJSスクリプト */
/**
 * 税抜統一（2026-12-18）の前に保存された仕入明細から作られた食材単価を、税抜に直す。
 *
 * 対象: 仕入連動の食材で、その食材の「最新の仕入明細」（同じ日付の別伝票がないもの）が
 *       税率の記録がない過去分（DeliveryItem.taxRate が null）で、明細が税込のもの。
 *       税込か判断できない明細（伝票の税区分が不明・混在）は「要確認」として表示し、触らない。
 *
 * 使い方:
 *   node scripts/recompute-net-prices.cjs                          … 読み取りのみ（現在の単価 → 税抜の単価を表示）
 *   node scripts/recompute-net-prices.cjs --rate10=明細ID,明細ID    … 指定した明細を10%（酒類など）として計算
 *   node scripts/recompute-net-prices.cjs --ids=明細ID,明細ID       … 指定した明細だけを対象にする
 *   node scripts/recompute-net-prices.cjs --apply                  … 書き込みを実行
 *
 * --apply で行うこと: 明細に税率（8 または 10）と税込・税抜を記録し、食材単価を税抜に更新する。
 * 接続先は DATABASE_URL。本番に書き込むときは、読み取りのみで対象を確認・承認してから --apply を付ける。
 * 計算は保存APIと同じ src/lib/tax.ts を使う。
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { PrismaClient } = require('@prisma/client');

const root = path.resolve(__dirname, '..');
const apply = process.argv.includes('--apply');
const listArg = (name) => {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  return arg ? new Set(arg.slice(name.length + 3).split(',').filter(Boolean)) : null;
};
const onlyIds = listArg('ids');
const rate10 = listArg('rate10') ?? new Set();

function loadTs(file, deps = {}) {
  const out = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const context = { exports: {}, Date, Intl, JSON, Math, Number };
  context.module = { exports: context.exports };
  context.require = (id) => {
    if (id in deps) return deps[id];
    throw new Error(`unexpected import: ${id}`);
  };
  vm.runInNewContext(out, context, { filename: file });
  return context.exports;
}

const amounts = loadTs('src/lib/deliveryAmounts.ts');
const tax = loadTs('src/lib/tax.ts', { './deliveryAmounts': amounts });

function hostOf(url) {
  try { return new URL(url).host; } catch { return '(不明)'; }
}
const yen = (n) => (Math.round(n * 100) / 100).toLocaleString('ja-JP');

async function main() {
  const prisma = new PrismaClient();
  console.log(`接続先: ${hostOf(process.env.DATABASE_URL ?? '')}`);
  console.log(apply ? 'モード: 書き込み（--apply）' : 'モード: 読み取りのみ');

  const ingredients = await prisma.ingredient.findMany({
    where: { priceSource: 'delivery' },
    select: {
      id: true, storeId: true, name: true, unit: true, costPerUnit: true, lastUpdated: true,
      store: { select: { name: true } },
      deliveryItems: {
        select: {
          id: true, quantity: true, unit: true, totalPrice: true, taxRate: true, priceIncludesTax: true,
          deliverySlip: { select: { id: true, vendor: true, createdAt: true, ocrRawData: true } },
        },
      },
    },
  });

  const plans = [];
  const review = [];
  for (const ing of ingredients) {
    const lines = [...ing.deliveryItems].sort((a, b) =>
      amounts.getDeliveryDocumentDate(b.deliverySlip).localeCompare(amounts.getDeliveryDocumentDate(a.deliverySlip)) ||
      b.deliverySlip.createdAt.getTime() - a.deliverySlip.createdAt.getTime());
    const latest = lines[0];
    if (!latest || latest.taxRate !== null || !(latest.totalPrice > 0)) continue;
    if (onlyIds && !onlyIds.has(latest.id)) continue;
    const date = amounts.getDeliveryDocumentDate(latest.deliverySlip);
    const where = `${ing.store.name} / ${ing.name}（${latest.deliverySlip.vendor ?? '取引先不明'} ${date}，明細ID ${latest.id}）`;
    if (lines.filter((l) => amounts.getDeliveryDocumentDate(l.deliverySlip) === date).length > 1) {
      review.push(`${where}: 同じ日付の伝票が複数あるため対象外`);
      continue;
    }
    const basis = amounts.readReceiptMetadata(latest.deliverySlip.ocrRawData)?.taxBasis ?? null;
    const includesTax = latest.priceIncludesTax ?? tax.resolveLineIncludesTax(basis);
    if (includesTax === null) {
      review.push(`${where}: 伝票の税区分が「${basis ? amounts.TAX_BASIS_LABELS[basis] : '記録なし'}」で税込か判断できないため対象外`);
      continue;
    }
    const taxRate = rate10.has(latest.id) ? 10 : tax.DEFAULT_PURCHASE_TAX_RATE;
    const net = tax.netUnitCost({ totalPrice: latest.totalPrice, quantity: latest.quantity, taxRate, priceIncludesTax: includesTax });
    if (net === null) continue;
    plans.push({ ing, latest, taxRate, includesTax, net, where });
  }

  console.log(`\n対象: ${plans.length}件`);
  for (const p of plans) {
    const change = Math.abs(p.net - p.ing.costPerUnit) < 0.005 ? '変更なし' : `${yen(p.ing.costPerUnit)} → ${yen(p.net)} 円/${p.ing.unit}`;
    console.log(`- ${p.where}: ${p.includesTax ? '税込' : '税抜'}明細・${p.taxRate}%，金額 ${yen(p.latest.totalPrice)}円 / ${p.latest.quantity}${p.latest.unit}，単価 ${change}`);
  }
  if (review.length) {
    console.log(`\n要確認（触りません）: ${review.length}件`);
    for (const r of review) console.log(`- ${r}`);
  }
  if (!apply) {
    console.log('\n読み取りのみで終了しました。内容を確認してから --apply を付けて実行してください。');
    await prisma.$disconnect();
    return;
  }

  let updated = 0;
  for (const p of plans) {
    await prisma.$transaction(async (tx) => {
      await tx.deliveryItem.update({ where: { id: p.latest.id }, data: { taxRate: p.taxRate, priceIncludesTax: p.includesTax } });
      // 読み取り後に単価が変わっていたら（画面で修正された等）上書きしない
      const res = await tx.ingredient.updateMany({
        where: { id: p.ing.id, priceSource: 'delivery', lastUpdated: p.ing.lastUpdated },
        data: { costPerUnit: p.net },
      });
      if (res.count !== 1) throw new Error(`${p.where}: 実行中に食材が変更されたため中止しました`);
    });
    updated += 1;
  }
  console.log(`\n書き込み完了: ${updated}件`);
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
