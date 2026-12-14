/** The household id from `?join=`, only if it looks like a Drive file id. */
export function parseJoinParam(search: string): string | null {
  const v = new URLSearchParams(search).get('join');
  return v !== null && /^[A-Za-z0-9_-]{10,200}$/.test(v) ? v : null;
}

/** baseUrl is origin + pathname. */
export function inviteUrl(baseUrl: string, householdId: string): string {
  return `${baseUrl}?join=${householdId}&openExternalBrowser=1`;
}

export function inviteText(householdName: string, email: string, url: string): string {
  return `「${householdName}」の家計簿に招待しました。
1. このリンクを Safari か Chrome で開いてください（LINE の中では開けません）
${url}
2. ${email} の Google アカウントでログイン
3. 「家計に参加する」を押して、出てきたファイルを選ぶ`;
}

export function shareEmailMessage(url: string): string {
  return `家計簿アプリへの招待です。このファイルは直接開かずに、次のリンクを Safari か Chrome で開いて「家計に参加する」を押してください。 ${url}`;
}

export function isInAppBrowser(ua: string): boolean {
  return /\bLine\/|FBAN|FBAV|Instagram|MicroMessenger|KAKAOTALK/i.test(ua);
}
