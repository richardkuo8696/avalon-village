# 阿瓦隆

3D 卡通阿瓦隆桌遊。點連結就能玩，手機、平板、電腦都可以，5 到 10 人連線加視訊；人不夠時由電腦玩家補位。

**開始玩：<https://richardkuo8696.github.io/avalon-village/>**

## 怎麼開一局

1. 一個人按「開房間」，再按「邀請朋友」，把連結或 QR code 傳出去。
2. 朋友點連結，按「進村」。
3. 房主按「開始」。不到 5 人會自動補電腦玩家。

房主的畫面要一直開著，因為整局的資料存在房主的裝置上。重新整理沒關係，會回到原本的位子。

## 規則

和原版阿瓦隆一致：人數與陣營比例、五個任務的出隊人數、過半才通過（平手算否決）、連續五次否決壞人贏、7 人以上第四個任務要兩張失敗、三次成功後刺客猜梅林。

角色：梅林、派西維爾、亞瑟的忠臣、刺客、莫甘娜、莫德雷德、奧伯倫、莫德雷德的爪牙，以及湖中女神。

另外加的玩法：

- **猜刺客**：結局揭曉前，每位好人猜誰是刺客，猜中多一顆星，不影響勝負。
- **天黑請閉眼**（預設開啟）：開局時照原版的順序，壞人、梅林、派西維爾輪流睜眼。壞人可以偷偷跟同伴打招呼，其他人閉著眼抓螢火蟲。
- **抓到刺客就逆轉**（預設關閉）：任務失敗三次時，過半好人猜中刺客就反敗為勝。
- **偷偷貼標記**：點人物可以貼上自己的猜測，只有自己看得到。

## 開發

```sh
npm install
npm run dev      # 本機開發
npm test         # 規則、電腦玩家、房主邏輯
npm run build    # 輸出到 docs/，GitHub Pages 直接使用
```

多人連線測試：開著 `npx vite --port 5199` 與 `node test/broker.mjs 9001`，再執行 `CHROME=/path/to/chrome node test/e2e.mjs`。

正式版兩人對戰測試：`npm run build` 後，開著 `node test/broker.mjs 9001`，執行 `CHROME=/path/to/chrome node test/duo.mjs`（玩完一整局）與 `node test/input.mjs`（逐項檢查打字、聊天、語音、選人物、選角色）。另有 `node test/echo.mjs` 量不戴耳機時的回音。

| 檔案 | 用途 |
| --- | --- |
| `src/engine.js` | 規則引擎 |
| `src/bots.js` | 電腦玩家，只看得到自己該知道的事 |
| `src/host.js` `src/session.js` `src/net.js` | 房主邏輯與加密連線（公開 MQTT 轉送站） |
| `src/rtc.js` | 視訊與語音（WebRTC 點對點） |
| `src/world.js` `src/cast.js` `src/fx.js` `src/toon.js` | 3D 村莊、角色、特效、動漫風材質 |
| `src/main.js` `src/text.js` | 介面與所有文字 |

改了畫面上的文字後，要重跑 `sh tools/font.sh Huninn-Regular.ttf`，不然新字會用系統字型顯示。

## 素材

- 3D 模型與動作：[KayKit](https://kaylousberg.com)，Kay Lousberg，CC0
- 字型：[jf open 粉圓](https://github.com/justfont/Huninn)，SIL OFL 1.1
- 其他圖示、角色卡、特效、音樂都是為這個專案製作的
