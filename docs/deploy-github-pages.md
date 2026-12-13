# 公開の手順（GitHub Pages）

家計簿アプリをインターネット上に公開し、家族がURLを開くだけで使えるようにする手順です。費用はかかりません。Google Cloud の設定（[setup-google-cloud.md](setup-google-cloud.md)）が終わっていることが前提です。

公開URL：<https://sanshin5050.github.io/kakeibo/>

## 1. GitHub アカウントの 2 段階認証

アカウント `sanshin5050` で GitHub にログインし、2 段階認証を有効にします。

1. 右上のアイコン → Settings → Password and authentication を開きます。
2. 「Two-factor authentication」で「Enable」を押し、認証アプリ（またはパスキー）の案内に従って設定します。
3. 表示される回復コード（リカバリーコード）は、紙に書くなどして安全な場所に保管します。

## 2. リポジトリを作る

1. GitHub 右上の「+」→「New repository」を押します。
2. Repository name に `kakeibo` と入力します（この名前が公開URLの一部になります）。
3. 公開範囲は **Public** を選びます。無料で Pages を使うには Public が必要です。
4. 「Add a README」などのチェックは入れず、空のまま「Create repository」を押します。

Public にすると、**プログラム（コード）は誰でも見られるようになります**。ただし、家計のデータや秘密の鍵はコードに入っていません。家計のデータはあなたの Google ドライブにだけあります。

また、`VITE_GOOGLE_*` の 3 つの値（クライアント ID・API キー・プロジェクト番号）は、公開されたサイトの中に含まれるため、見ようと思えば誰でも見られます。これは仕組み上避けられません。そのため Google Cloud 側で制限しています。API キーはファイルを選ぶ画面（ピッカー）にだけ使え、しかもこのサイトからだけ使えます。クライアント ID もこのサイトからだけ使えます。パスワードのような秘密ではありません。

## 3. Pages を有効にする

1. リポジトリの Settings → Pages を開きます。
2. 「Build and deployment」の Source を **GitHub Actions** にします。

## 4. Variables を登録する

1. リポジトリの Settings → Secrets and variables → Actions を開きます。
2. 「Variables」タブを選び、「New repository variable」で次の 3 つを登録します。名前は一字一句そのまま入力してください。

   | Name | Value |
   | --- | --- |
   | `VITE_GOOGLE_CLIENT_ID` | クライアント ID（`…apps.googleusercontent.com`） |
   | `VITE_GOOGLE_API_KEY` | API キー |
   | `VITE_GOOGLE_APP_ID` | プロジェクト番号（数字） |

   値は、手元の `.env.local` と同じものです。「Secrets」ではなく「Variables」に登録します。

登録を忘れたまま公開しようとすると、自動処理が「変数が未設定です」というエラーで止まります（設定の無いアプリが公開されるのを防ぐためです）。

## 5. パソコンのコードを送る（push）

アプリのフォルダでターミナルを開き、次を実行します。

```
git remote add origin https://github.com/sanshin5050/kakeibo.git
git push -u origin main
```

初回はログインを求められます。案内に従ってください。`main` ブランチがまだ無い場合は、先に作業内容を `main` に取り込んでから実行します。

## 6. 公開されたか確認する

1. リポジトリの「Actions」タブを開きます。
2. 「Deploy to GitHub Pages」が実行されています。緑のチェックが付けば成功です（1〜3 分ほど）。
3. 手順 5 の push の時点で自動処理が走ります。万一 Variables の登録前に走って失敗した場合は、Actions の失敗した実行を開き、「Re-run all jobs」を押します。
4. 成功したら <https://sanshin5050.github.io/kakeibo/> を開き、アプリが表示されることを確認します。

赤い×が付いたときは、実行をクリックして、エラーが出ている手順を確認してください。

## 7. 家族への配り方

家族は URL を開くだけで使えます。インストールや特別な作業は要りません。URL を LINE などで送ってください。

- **Android（Chrome）**：URL を開き、右上のメニュー（︙）→「ホーム画面に追加」。
- **iPhone（Safari）**：URL を開き、下の「共有」ボタン → 「ホーム画面に追加」。

ホーム画面のアイコンから、アプリのように開けます。

## 8. 更新したとき

アプリを直して `main` に push すると、自動で作り直されて公開サイトが入れ替わります。家族は何もしなくて構いません。次にアプリを開いたとき（開きっぱなしなら一度閉じて開き直したとき）に、新しい版になります。

## 9. 公開URLを変えたとき

リポジトリ名やアカウント名を変えると、公開URLも変わります。その場合は、Google Cloud の「承認済みの JavaScript 生成元」と API キーの HTTP リファラーを新しいURLに直してください（[setup-google-cloud.md](setup-google-cloud.md) の手順 4・5）。
