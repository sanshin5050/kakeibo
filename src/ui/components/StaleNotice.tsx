/** Shown after a failed write: the screen's data may be out of date, so writing again could duplicate ids. */
export function StaleNotice({ onReload }: { onReload: () => Promise<boolean | void> }) {
  return (
    <div class="notice">
      <p>再読み込みしてからやり直してください</p>
      <button type="button" onClick={() => void onReload()}>再読み込み</button>
    </div>
  );
}
