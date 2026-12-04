# MSX1（規格）

調査日: 2026-12-03
出典取得日: 2026-12-03、2026-12-04（転記）
資料段階: 二次資料による規格記録

## 確認済み（規格概要）

- MSX（初代規格）は1983年に発表された最初のMSX規格で、後発規格と区別するため「MSX1」とも呼ばれる。[M1]
- MSXはMicrosoftとアスキーが提唱した8ビットパソコンの共通規格として記載される。[M3]
- 初代規格の仕様表ではROM 32KBにBIOSとMSX-BASICを含み、メインRAMは8〜64KB、VRAMは16KB、TMS9918相当のVDP、拡張スロット最低1個と記載される。[M1]
- MSX-BASICはROM搭載とされ、MSX（1）用は「Version 1.x」と記載される。1.xより細かな版番号は資料から特定できない。[M2]
- SCREEN 0はテキスト40×24文字、SCREEN 1はテキスト32×24文字と記載される。[M1]

## 確認済み（メーカー・機種ごとの差）

- 共通規格に沿いながら、メーカー各社が内蔵プログラム、内包する機器、デザイン、価格などで差別化したと記載される。[M1]
- MSX-BASIC記事は、MSX用BASICコンパイラの初版が雑誌に発表されたこと、関連する「ログイン」誌の連載作品名に由来することを記載する。[M2]
- MSX（初代規格）記事は、三洋電機特機の機種について、月刊アスキー等の総合誌には記事・広告が載り、MSX専門誌ではあまり取り上げられなかったと記載する。これは当該機種群についての記事記載であり、MSX全体の雑誌掲載傾向を示すとは限らない。[M1]

## 観察

- 発売年について、規格の発表は1983年と記載される。主要メーカー製品は1983年秋から年末までに出揃ったとの記載もあるが、日本・海外別の製品発売年は資料から特定できない。[M1][M3]
- 後続規格としてMSX2、MSX2+、MSXturboRが挙げられる。詳細は後の項目に回し、この資料では扱わない。[M3]

## 推測

- 推測として確定情報に加えた項目はない。

## 未確認事項

- MSX-BASIC Version 1.xの細かな版番号とメーカー・機種ごとのROM差
- LOCATE相当命令の有無、構文、画面位置指定の挙動
- 日本・海外の地域別発売年、および個別機種の発売時期
- メーカー・機種ごとのRAM容量、周辺機器の標準搭載・別売構成の具体例
- 雑誌プログラムリストや移植事例の掲載状況・頻度。取得した記事には一部の雑誌関連記載があるが、MSX1全体を代表するかは未確認
- メーカー規格書・BASICマニュアル等の一次資料による確認。記事本文は資料内に保存していない

## 一次資料の所在

以下はすべてチャットでの検索結果（Claudeによる調査、2026-12-04）の転記であり、**転記(ORCA未再確認)**。URLの到達確認はしていない。資料本文は保存していない。

- MSX Technical Data Book — https://archive.org/details/MSXTechnicalDataBook
  種別: 一次（公式仕様書のスキャンとの転記。ソニー刊、1984年マイクロソフト著作、アスキー制作との説明）。SCREEN 0/1の文字画面寸法、WIDTHの範囲、LOCATEの座標指定とカーソル表示切替、CLS、INKEY$、INPUT、RAM最小16KB・ROM 32KBについて本文に記載があるとの転記。TIME、ON INTERVAL、STICK、STRIGの本文記載と位置は未確認との転記。
- Yamaha CX5M 取扱説明書 — https://www.manualslib.com/manual/3423636/Yamaha-Cx5m.html?page=44
  種別: メーカー資料（機種固有）。TIMEが毎秒60回更新される内部カウンタであり、INTERVAL、STRIG、KEY等のON/OFF/STOP割り込みの記載があるとの転記。
- MSX wiki「ON INTERVAL GOSUB」— https://msx.org/wiki/ON_INTERVAL
  種別: 二次資料（コミュニティwiki）。MSX-BASIC 1.0以上で利用でき、時間単位が1/60秒または1/50秒との転記。
- The Complete MSX Programmer's Guide — https://dn721505.ca.archive.org/0/items/TheCompleteMSXProgrammersGuide/The%20Complete%20MSX%20Programmers%20Guide_text.pdf
  種別: 二次資料（Melbourne House刊行物）。目次にLOCATE、INKEY$、WIDTH、TIMEが記載されているとの転記（目次のみ）。
- 食い違い候補 — 本資料の「確認済み（規格概要）」にあるメインRAM 8〜64KB [M1] と、上記Technical Data BookのRAM最小16KBという転記は、実機の幅と規格上の最小値の粒度差である可能性があるとの指摘。解釈は未確認であり、既存記載は変更していない。

## 出典

- [M1] https://ja.wikipedia.org/wiki/MSX_(%E5%88%9D%E4%BB%A3%E8%A6%8F%E6%A0%BC)
- [M2] https://ja.wikipedia.org/wiki/MSX-BASIC
- [M3] https://ja.wikipedia.org/wiki/MSX

## 更新履歴

- 2026-12-03: 取得した二次資料に基づき初版作成。出典不足の注意と未確認事項を記録。
- 2026-12-04: 一次資料の所在と関連する参照先を「転記(ORCA未再確認)」として追記。チャット検索結果の転記、ORCA未再確認。
- 2026-12-04: Core Testでの確認状況への参照を追加。転記(Claude検索、ORCA未再確認)。

Core Testでの確認状況は[`../core-test.md`](../core-test.md)を参照。
