# 確認済みアカウント削除

**機能ブランチ:** feature-auth-deprovision-outcome

## Auth が確定した削除結果を必須にする

Jitsi 1.6.16 は、実行中のステージコンテキストと `system:contracts` を通じて `auth:deprovisionOutcome` プロトコル v1 を解決します。提供元が確認した確定済みの削除だけが、元のアカウントのクリーンアップを許可します。変更可能な入力や公開された永続化結果から、その権限を付与したり対象を変えたりすることはできません。契約が欠落または不適合の場合は安全側に停止します。従来の会議所有権、リソース削除順序、エラー処理、モジュールのライフサイクルを維持します。

## ホストとモジュールのリリースを調整する

この補完変更には、候補版 Auth 2.2.12 の結果契約と Core 0.6.6 の不変な flow ステージ参照が必要です。これは連携したリリースの依存関係であり、ホストが既に公開済みであるとの主張ではありません。モジュールを有効にする前に対応ホストを導入し、旧 Jitsi 利用側も更新してから、その整理処理が保護されたと判断してください。[PR #33](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/pull/33) の検証済みゲスト受け入れの変更を維持します。旧ホスト向けの代替処理はありません。

ホストを使う検証には、ローカルの Cognis 候補 `dd4da31aa021aa6e714473bff2486d59a2d37521` を使用しました。公開 Core パッケージと登録済み Jitsi 整理フックを通じて、保持された過去の呼び出しペアの再利用、偽のコンテキストへの置換、拒否された削除と確定済み削除それぞれの公開結果の変更という四つの合成ケースが成功しました。これは検証対象の候補を記録するもので、ホストの公開済みリリースを示すものではありません。

## 登録済み flow で整理処理を検証する

合成テストは、エクスポートされた bootstrap と登録済みの整理・保存 flow を実行します。偽装結果、対象変更、呼び出しの対応付け、提供元の有効期間、リソース障害、任意の Whiteboard、無効化と再有効化、アンインストールを検証します。サーバーのみの変更であり、チュートリアルの操作項目や進行手順は追加しません。検証によって実際のアカウント、会議、外部リソースが変更されることはありません。

## マーケットの README を検査

各言語のマーケット向け README に、同じ言語の使い方と技術資料へのリンクがあることを検査します。

## Jitsi の文書を公開

使い方にはホストの前提条件を記載し、技術資料には確認済みアカウント削除の契約を記載します。

## コミット

- [411b7d5](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/411b7d53a3a98927252a62854861dcb332bcbe7f)
- [428d196](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/428d1965858f28e1c01b7b9af788b924b84a8382)
- [4addd58](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/4addd58fbedf524e7d5bb573df957503f3e49f1b)
- [1fde6be](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/1fde6be8b75a24aa34971ab52393789e37f7aa0a)
