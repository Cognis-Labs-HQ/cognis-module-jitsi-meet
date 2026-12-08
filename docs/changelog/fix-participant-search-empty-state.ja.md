# 参加者検索

**機能ブランチ:** fix-participant-search-empty-state

## 候補があるときに検索を表示

検索ボタンは選択可能な参加者がいる場合にのみ表示されます。一覧が空でも単独の会議を開始できます。 プレビュー内の候補をすべて選択した後も、対象となる参加者が残っていれば検索できます。準備ガイドは、検索ボタンが表示されているときにのみ検索を案内します。

## 共有ミーティングを開く

ゲストにはリンクのパスワード入力より先に未完了の要件が表示されます。アクセスが許可されると、認可されたルームのパスワードとチャットの鍵が自動的に読み込まれます。

## 読み込み済みのミーティングのプロフィールリソースを使う

ゲストプロフィールは認可済みミーティングのアバター名前空間を再利用し、ミーティングの UI リソースを再取得しません。

## ゲストのライブセッション

モジュールは現在の参加状況を確認し、ゲストだけが残った場合に共有セッションの終了を報告します。Cognis Share がログインとアカウント作成を案内します。

## チャットにゲスト名を表示

会議のチャットには共有セッションで生成されたゲスト名が表示されます。新規メッセージでは一時プロフィールの有効期限が切れた後も名前が保持されます。

## コミット

- [652f993](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/652f993b0a4028c55ebf7a38710bcf48dfb84dc4)
- [7ecbd10](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/7ecbd1051ae9ce5813f8801b7133ab62f3aed7b0)
- [5ba4d46](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/5ba4d46314d2a51892e6cd89925bb0c999af2c7a)
- [ce3c659](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/ce3c6592a8a805e03e02d80841fa33d3ad407ec6)
- [002f88b](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/002f88bbd0a9fe89b473e5614d6ee5d8687ba9c4)
- [0a2e133](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/0a2e133f5d700389ab19bf00a3bf8f82a37d9f70)
