/** Authorization: Bearer ヘッダーからトークンを取り出す（iPhoneアプリ用） */
export function bearerToken(header: string | null | undefined): string | undefined {
  const match = header?.match(/^Bearer\s+(\S+)$/i);
  return match?.[1];
}
