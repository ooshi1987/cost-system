import type { Metadata } from 'next';
import Link from 'next/link';

// 下書き（2026-12）。【】の箇所は公開前に運営者が確定する。公開・本番反映は運営者の了承後。
export const metadata: Metadata = {
  title: 'プライバシーポリシー | Costra',
};

const OPERATOR = '【運営者名】';
const CONTACT = '【お問い合わせ先メールアドレス】';
const UPDATED = '2026年【月】【日】';

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-10 text-gray-800 leading-relaxed">
      <h1 className="text-2xl font-bold mb-2">プライバシーポリシー</h1>
      <p className="text-sm text-gray-500 mb-8">最終更新日：{UPDATED}</p>

      <p className="mb-6">
        {OPERATOR}（以下「運営者」）は，飲食店向け原価管理サービス「Costra」（Web 版および iPhone アプリ。以下「本サービス」）における利用者の情報の取り扱いを，以下のとおり定めます。
      </p>

      <Section title="1. 取得する情報">
        <ul className="list-disc pl-6 space-y-1">
          <li>アカウント情報：会社名・店舗名，メールアドレス，パスワード（暗号化して保存し，運営者も元の文字列は見られません）</li>
          <li>お店の業務データ：食材，メニュー，レシピ，納品伝票の内容，売上・経費，日報などの入力内容</li>
          <li>写真：納品伝票やレジ締めなど，利用者が読み取りのために撮影・選択した画像</li>
          <li>お支払い情報：有料プランの決済に関する情報（カード番号は決済代行会社が管理し，運営者は保存しません）</li>
          <li>利用状況：ログイン日時，AI 読み取りの利用回数，エラーの記録など，サービスの運営に必要な記録</li>
        </ul>
      </Section>

      <Section title="2. 利用目的">
        <ul className="list-disc pl-6 space-y-1">
          <li>本サービスの提供（原価・売上・経費の計算と表示，複数端末での同期）</li>
          <li>写真からの品名・数量・金額の読み取り</li>
          <li>ログイン，パスワード再設定などの本人確認とご連絡</li>
          <li>有料プランの請求</li>
          <li>不具合の調査，不正利用の防止，サービスの改善</li>
        </ul>
        <p className="mt-2">広告の配信や，利用者の情報を販売することはしません。</p>
      </Section>

      <Section title="3. 外部サービスへの提供（業務の委託）">
        <p className="mb-2">本サービスは，次の外部サービスを使って運営しています。各社には，下記の目的に必要な範囲でのみ情報を渡します。</p>
        <ul className="list-disc pl-6 space-y-1">
          <li>Anthropic, PBC（米国）：写真の読み取り（AI による文字の読み取り）。撮影した写真と読み取りの指示を送ります。</li>
          <li>Vercel Inc.（米国）：Web サーバーと写真の保存</li>
          <li>Neon, Inc.（米国）：データベース</li>
          <li>Stripe, Inc.（米国）：有料プランの決済</li>
          <li>Resend, Inc.（米国）：パスワード再設定などのメール送信</li>
        </ul>
        <p className="mt-2">これらの事業者は外国にあるため，個人情報は外国に移転されます。各社は自社の規約とプライバシーポリシーに基づいて情報を扱います。</p>
        <p className="mt-2">iPhone アプリでは，写真を初めて読み取る前に，AI に送ることの説明を表示し，同意を得てから読み取ります。</p>
      </Section>

      <Section title="4. 第三者への提供">
        <p>法令に基づく場合を除き，利用者の同意なく第三者に個人情報を提供しません。</p>
      </Section>

      <Section title="5. 保存期間と削除">
        <p>情報はアカウントが有効な間保存します。アカウントの削除やデータの削除をご希望の場合は，下記のお問い合わせ先までご連絡ください。ご本人であることを確認のうえ，削除します。法令で保存が義務づけられた記録を除きます。</p>
      </Section>

      <Section title="6. 安全管理">
        <p>通信の暗号化，パスワードの暗号化保存，店舗ごとのアクセス制限など，情報を守るための対策を行います。</p>
      </Section>

      <Section title="7. 開示・訂正・利用停止の請求">
        <p>ご自身の情報の開示，訂正，利用停止，削除をご希望の場合は，お問い合わせ先までご連絡ください。法令に従って対応します。</p>
      </Section>

      <Section title="8. このポリシーの変更">
        <p>内容を変更する場合は，このページでお知らせします。</p>
      </Section>

      <Section title="9. お問い合わせ先">
        <p>{OPERATOR}<br />{CONTACT}</p>
      </Section>

      <p className="mt-10 text-sm">
        <Link href="/" className="text-blue-600 underline">Costra のトップへ</Link>
      </p>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="text-lg font-semibold mb-2">{title}</h2>
      {children}
    </section>
  );
}
