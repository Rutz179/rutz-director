# Rutz Director (Rutz 战术视角演出导演)

基于 `rutz-diorama`（v2.7.0+）的无侵入式战术视角演出模块，适用于 Foundry VTT v13。不修改原版 `rutz-diorama` 源码，通过原型链挂钩实现镜头编排、立牌出场动画、电影黑边与名牌、动态移轴景深以及全员 Socket 同步。

## 安装方式

- 方式 A：将 `rutz-director/` 目录整体放入 Foundry 的 `Data/modules/rutz-director/`。
- 方式 B：将压缩包在 `Data/modules/` 目录中解压（压缩包内含顶层 `rutz-director/` 文件夹）。
- 进入世界 → 模块管理 → 勾选启用 **Rutz 战术视角演出导演 (Rutz Director)**（需同时启用 `rutz-diorama`）。

## 快速试用

1. GM 点击左侧「指示物」工具栏中的 **导演演出台**（胶片打板图标），或打开战术视图后点击 Rutz 浮动面板里的同款图标；开启「允许玩家使用头顶表情包」后，玩家端也会出现打板图标，点击可呼出精简版「角色表情包」面板并自动关联本人角色 Token。
2. 面板分为 **「镜头大片」**（14 套涵盖 Boss 登场、获得物品、龙威震慑、黑白时停斩、灵魂出窍、神圣飞升、灾厄雷暴、戏剧摔倒、小队点名等预设）与 **「表情与发宝」**（8 个不锁屏头顶 Q 弹表情、自定义图片表情包选图、以及直接读取背包道具的「获得物品」演出）双页签。
3. GM 可通过顶部的 **「接管镜头(切镜锁定)」** 开关选择是否强切全体玩家镜头：不勾时只原地同步立牌动作、头顶发宝卡片、冒泡与天气特效，不打断任何人当前观察视角。
4. 安装并启用 **Rideable** 时，顶部自动显示 **「骑乘联动」** 开关（默认开启）：对骑手或坐骑任一方触发演出或气泡时，坐骑与所有骑手会作为同一整体同步动作、受光、倒地或 Q 弹震颤，并按整组包围盒取景，无需在「只演人」和「只演龙/马」之间二选一。
5. 可用「视角微调」滑块现场调整景别倍距、俯仰补偿与电影黑边比例（对大体型怪或狭窄室内场景非常实用）。
6. 点击 **复制最后运行宏** 可直接拿到对应一行宏代码，粘贴到 Foundry 快捷栏或技能/发宝触发流程中复用。

## 宏 API（`game.rutzDirector`）

```js
// 1. 触发「获得物品」塞尔达高举圣物动画
await game.rutzDirector.lootReveal({
  name: "阳炎圣剑",
  img: "icons/weapons/swords/sword-gold-holy.webp",
  rarity: "legendary",
  subtitle: "传说长剑 · 光芒流转",
  sync: true
});

// 2. 不锁镜头在角色头顶冒出表情包或图片贴纸
await game.rutzDirector.emote("alert", { text: "有埋伏！", sync: true });

// 3. 运行任意镜头预设
await game.rutzDirector.playPreset("timestop-slash", {
  title: "刹那拔刀",
  subtitle: "SLASH!!",
  sync: true,
  restoreCamera: true
});

// 4. 急停并复位
game.rutzDirector.stop({ sync: true, restoreCamera: true });
```
