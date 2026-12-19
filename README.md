# Rutz's Tactics View: Director

택틱스 뷰(`rutz-diorama`)에 영화 같은 연출을 더하는 추가 모듈입니다. 택틱스 뷰 파일은 건드리지 않습니다.
Cinematics add-on for Rutz's Tactics View (`rutz-diorama`). It leaves the Tactics View files untouched.

**만든 사람 / Made by / 制作**: 看透心灵之眼, 玉米 — 무료 공개 / free to share

**관리 / Maintained by**: Rutz (택틱스 뷰에 맞춘 정리·한국어·영어·일본어 / packaging for Tactics View, Korean, English, Japanese)

화면 글 / Languages: 한국어 · English · 日本語 · 简体中文

**매니페스트 / Manifest URL**:

```
https://github.com/Rutz179/rutz-director/releases/latest/download/module.json
```

## 한국어

- **필요**: Foundry V13·V14, 택틱스 뷰 2.7.0 이상
- **설치**: Foundry 첫 화면 → 애드온 모듈 → 모듈 설치 → 위 매니페스트 URL을 붙여 넣습니다. 직접 넣을 때는 폴더 이름이 꼭 `rutz-director`여야 합니다.
- **열기**: 토큰 도구 막대의 클래퍼 아이콘, 또는 택틱스 뷰 위 같은 아이콘
- **연출 19가지**: 보스 등장, 아이템 획득, 영웅 클로즈업, 소환·솟아오름, 강타, 용의 포효, 시간 정지 일섬, 그림자 순간이동, 신성한 각성, 재앙의 뇌우, 임팩트 프레임, 히트 스톱, 스피드 램프, 슬로모션 회피, 포커스 풀, 전장 둘러보기, 파티 점호, 숙명의 대치, 꽈당
- **말풍선·아이템**: 머리 위 말풍선 8가지(그림도 가능), 캐릭터 소지품에서 고르는 아이템 획득 연출
- **말풍선 휠**: B를 누른 채 원하는 쪽으로 움직이고 놓습니다(키는 조작 설정에서 변경).
- **모두의 카메라 가져오기**: 끄면 카메라는 그대로 두고 동작·말풍선·카드만 모두에게 보입니다.
- **플레이어 말풍선**: 설정에서 켜면 플레이어도 자기 토큰에 말풍선을 띄웁니다.
- **Rideable**: 켜져 있으면 탈것과 탄 사람이 함께 움직입니다.
- **자동 연출** (자동 탭): 시네마틱 스테이지(크리 컷인)와 함께 쓰면, 주사위 20이나 치명타에 정한 확률로 연출이 저절로 나옵니다.
- **안내**: https://github.com/Rutz179/rutz-diorama/wiki/디렉터

## English

- **Needs**: Foundry V13 or V14, Tactics View 2.7.0+
- **Install**: Foundry setup → Add-on Modules → Install Module → paste the manifest URL above. Installing by hand? The folder must be named `rutz-director`.
- **Open**: the clapperboard in the Token controls, or the same icon in the Tactics View.
- **19 cinematics** in four groups, **8 head emote bubbles** (images too), an **item-get reveal** picked from the actor's inventory.
- **Emote wheel**: hold B, move toward a bubble and release (rebind it in Configure Controls).
- **Take over everyone's camera**: off = everyone sees the moves, bubbles and cards, but cameras stay put.
- Players can send bubbles for their own tokens when the setting allows it. Rideable mounts move with their riders.
- **Auto** tab: with Cinematic Stage (crit cut-ins), a natural 20 or a critical hit plays a cinematic at the chance you set.
- **Guide**: https://github.com/Rutz179/rutz-diorama/wiki/Director

## 日本語

- **必要**: Foundry V13・V14、タクティクスビュー 2.7.0 以上
- **導入**: Foundry のセットアップ画面 → アドオンモジュール → モジュールをインストール → 上のマニフェスト URL を貼り付けます。手動で入れる場合、フォルダ名は必ず `rutz-director` にしてください。
- **開く**: トークンツールのカチンコのアイコン、またはタクティクスビュー上の同じアイコン
- **演出 19 種**、頭上の吹き出し 8 種（画像も可）、キャラクターの所持品から選ぶアイテム入手演出
- **吹き出しホイール**: B を押したまま出したい方へ動かして離します（キーは操作設定で変更）。
- プレイヤーも設定で許可すれば自分のトークンに吹き出しを出せます。
- **自動演出**（自動タブ）: Cinematic Stage（クリティカル・カットイン）と一緒に使うと、出目20やクリティカルで決めた確率で演出が自動で流れます。

## Macro / 매크로 (`game.rutzDirector`)

```js
await game.rutzDirector.playPreset("timestop-slash", { sync: true, restoreCamera: true });
await game.rutzDirector.emote("alert", { text: "Ambush!", sync: true });
await game.rutzDirector.lootReveal({ name: "Sunblade", img: "icons/weapons/swords/sword-gold-holy.webp", rarity: "legendary", sync: true });
game.rutzDirector.stop({ sync: true, restoreCamera: true });
```

원문(중국어) / Original (Chinese): [README.zh-CN.md](README.zh-CN.md)
