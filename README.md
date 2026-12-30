<p align="center">
  <img src="docs/media/hezhang.webp" width="100%" alt="合账本 · 多平台账单，合成一本账。微信支付、支付宝、多张银行卡">
</p>

<p align="center">
  微信买早餐，支付宝点咖啡，刷卡逛超市。<br>
  账单一起拖进<strong>合账本</strong>，算清每月花销。
</p>

<p align="center">
  <a href="https://github.com/damaojuan/HeZhang/releases/latest/download/HeZhang-Windows-x64.zip"><strong>下载 Windows 版</strong></a> · <a href="https://github.com/damaojuan/HeZhang/releases/latest/download/HeZhang-macOS-universal.dmg"><strong>下载 Mac 版</strong></a> · <a href="#开始使用">开始使用</a> · <a href="#一顿火锅的账">合账示例</a> · <a href="#导入自己的账单">账单格式</a> · <a href="docs/guide.md">手册</a>
  <br><sub>Windows 10 / 11　·　macOS 14+（Apple 芯片与 Intel）　·　账本保存在本机　·　无需登录</sub>
</p>

<p align="center">
  如果你喜欢合账本，或觉得它对你有帮助，欢迎在右上角点个 <a href="https://github.com/damaojuan/HeZhang#start-of-content"><strong>⭐ Star</strong></a>！
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/overview-night.webp">
    <img src="docs/media/overview-day.webp" width="100%" alt="合账本总览。上方显示个人净支出、收入和结余，下方是支出趋势、分类、用卡排行和最近收支。">
  </picture>
  <br>
  <sub>模拟数据　·　<a href="docs/overview.png">浅色</a>　/　<a href="docs/dark.png">深色</a>　/　<a href="docs/cards.png">多卡管理</a></sub>
</p>

## 一顿火锅的账

你和朋友吃火锅，用微信绑的银行卡先付了钱。微信账单写着 **¥219**，银行流水也扣了 **¥219**。晚上，朋友把自己那一半转了回来。

<img src="docs/media/example.webp" width="100%" alt="微信付款 219 元和银行扣款 219 元合并为一次消费。关联朋友转回的 109.50 元后，个人承担 109.50 元。">

合账本保留微信里的商户和商品信息，把银行扣款作为同一笔消费的凭证。你确认关联转回的钱后，**个人净支出是 ¥109.50**，这笔回款也不会再算作收入。

想亲手试一下？点首页的「先看演示」，进「对账中心」，把小乔转来的 ¥109.50 关联到「山隐火锅」。回到总览，看看净支出和收入怎么变。

## 从多份账单到一本账

| 想弄清什么 | 在合账本里怎么看 |
| :--- | :--- |
| **这个月花了多少？** | 导入同一时段的微信、支付宝和银行账单。在一个总览里看净支出、收入和结余，也能切换到近 3 个月、近半年或近一年。 |
| **哪张卡花得最多？** | 在「支付方式」登记常用卡，按银行、卡种和尾号匹配。「用卡排行」默认看个人净支出，也能切到刷卡金额，点卡片查看明细。 |
| **一笔扣款对应好几单？** | 从银行扣款里多选平台订单。用了余额和银行卡组合付款，也能按实际出资核对。[查看操作](docs/guide.md#一笔扣款多个订单) |
| **上次导到哪天了？** | [账单完整性检查](docs/guide.md#账单完整性检查)按微信、支付宝和每张银行卡提醒下次导出日期。选好文件就能看到重叠天数、实际跳过的重复流水和可能遗漏的日期。 |
| **哪些记录还需要我确认？** | 证据充分的重复付款会自动合并。点净支出旁的「暂计」，查看待核对交易、导入提示和缺少的账单来源。已合并的记录可以拆开。 |

## 开始使用

导入各平台导出的账单，文件在本机处理。合账本不需要你的支付平台或银行密码。

**Mac · macOS 14 或更新版本**

1. [**下载 Mac 通用版**](https://github.com/damaojuan/HeZhang/releases/latest/download/HeZhang-macOS-universal.dmg)　Apple 芯片和 Intel 共用一个 DMG。当前版本使用临时签名，尚未经过 Apple 公证。请先在[发布页](https://github.com/damaojuan/HeZhang/releases/latest)核对校验值。
2. 打开 DMG，把「合账本」拖入「应用程序」。推出安装磁盘，再从「应用程序」打开。[安装提示与迁移指南](macos/README.md)
3. 按 **⌘O** 导入账单，或按 **⇧⌘O** 在访达中打开账单收件夹。

**Windows 10 / 11 · 64 位**

1. [**下载最新版空白包**](https://github.com/damaojuan/HeZhang/releases/latest/download/HeZhang-Windows-x64.zip)　文件名为 `HeZhang-Windows-x64.zip`，可在[版本说明](https://github.com/damaojuan/HeZhang/releases/latest)查看更新内容和校验值。
2. 右键选择「全部解压」，放到自己能写入的新文件夹。双击里面的 `合账本.exe`，旁边的 `快速上手.html` 有离线图解。
3. 点「先看演示」试试合账。退出演示后，从空白账本开始。下次使用时打开同一个文件夹里的程序。

**已有账本？** 先在旧版「数据与备份」里创建加密备份，并妥善保存口令。Mac 原机升级时，按 **⌘Q** 退出后替换旧应用即可。Windows 换目录或跨平台迁移时，在空账本中恢复备份，核对数据后再处理旧目录。

<details>
<summary><strong>从源码构建 Windows 版</strong></summary>

需要 Windows x64、.NET Framework 4.8 和 Microsoft Edge WebView2 运行时。先关闭这个目录下的合账本，在项目根目录打开 PowerShell。

```powershell
.\native\build.ps1
.\合账本.exe
```

构建使用系统 C# 编译器和仓库内的 WebView2 组件。第一次打开是空账本，可以先看演示，退出演示后再导入自己的流水。

</details>

### 导入自己的账单

1. **添加银行卡**　在「支付方式」填写发卡行、卡种和本人卡号后四位。给常用卡取个名字，比如「工资卡」或「日常消费」。遇到同尾号或账单缺少尾号时，可以手动指定。
2. **导入同一时段的流水**　把多份文件拖进「导入账单」，核对日期、金额、收支方向和对应银行卡，再确认导入。表头特殊时可用 [银行卡模板](templates/银行卡流水模板.xlsx) 整理。
3. **核对个人支出**　在「对账中心」处理待确认的重复记录和亲友转回的垫付款。退款、内部转账与信用卡还款的计算方式见 [统计说明](docs/guide.md#看懂月总额)。

<details>
<summary><strong>支持哪些文件？</strong></summary>

| 来源 | 文件 |
| --- | --- |
| 微信支付、支付宝 | 用于个人对账的 XLSX、CSV 或包含这些文件的 ZIP |
| 储蓄卡、信用卡 | CSV、XLSX、分隔文本，或列清楚、可复制文字的人民币交易明细 PDF |
| 微信账单画面 | 选择或粘贴截图，逐笔核对后录入。Windows 使用简体中文文字识别，Mac 使用系统 Vision |

信用卡请导出逐笔消费明细。扫描件、只有应还总额的账单和部分 PDF 排版无法识别，请改用表格或[空白模板](templates/银行卡流水模板.xlsx)。

[怎样获取账单](docs/guide.md#从各平台获取完整原件)　·　[通用表格格式](docs/guide.md#银行卡通用表格)　·　[支持范围](docs/guide.md#支持范围)

</details>

## 数据与备份

Windows 的账本保存在应用目录，由当前 Windows 用户保护。Mac 的账本保存在 `~/Library/Application Support/HeZhang`，加密密钥保存在登录钥匙串中。**换电脑或重装系统前**，请在「数据与备份」中创建加密备份，另存一份并记住口令。两端都能恢复 `.hzbook` 备份，恢复会替换目标账本。

原始账单和导出的 CSV 可能包含明文个人信息。分享应用时请转发[发布页链接](https://github.com/damaojuan/HeZhang/releases/latest)，保留自己用过的目录。

在公开的 [Issues](https://github.com/damaojuan/HeZhang/issues) 反馈问题时，请用演示账本或虚构样例复现。请勿上传个人账单、账本备份、真实订单号或带有个人信息的截图。

<details>
<summary><strong>查看本地文件位置</strong></summary>

| 目录 | 内容 |
| --- | --- |
| `data/` | 账本、上一版和外观偏好 |
| `incoming/` | 自行放入的原始账单 |
| `backups/` | 独立口令加密的备份 |
| `exports/` | 明文 CSV 明细 |
| Windows 的 `outputs/` 或 Mac 的 `templates/` | 可编辑的模板副本 |
| Windows 的 `.webview/` 和源码目录下的 `work/` | 运行缓存、构建和测试临时文件 |

个人账本和运行缓存不会随源码分发。详情见 [隐私和维护](docs/guide.md#隐私和维护)。

</details>

<details>
<summary><strong>开发、测试与空白包构建</strong></summary>

Mac 版见 [原生自检与打包](macos/README.md#从源码构建)。下方示例用于 Windows。

单元测试使用 Node.js 22 或更高版本。界面测试另需本机 Edge、Playwright 和 JSZip，生成的截图放在 `work/screenshots/`。

```powershell
node --test tests/*.test.js
node tools/volume.mjs

# 可选界面测试
npm install --ignore-scripts --no-package-lock
npm run test:ui

# 构建程序后，在独立目录自检
$check = Start-Process -FilePath '.\合账本.exe' -ArgumentList '--check' -WindowStyle Hidden -Wait -PassThru
$check.ExitCode

# 从当前 Git 提交生成空白版，输出到 work/releases/
.\tools\package.ps1
```

桌面自检使用模拟数据，退出码 0 表示通过。打包只使用当前 Git 提交，未提交的修改不会进入压缩包。

- [macos](macos) 包含 AppKit 窗口、WKWebView、钥匙串、Vision 截图识别与磁盘映像构建脚本。
- [native](native) 包含 WinForms 宿主、本机存储、截图识别与构建脚本。
- [ui](ui) 包含原生 JavaScript 界面、账单解析、匹配和统计。
- [tests](tests) 和 [tools](tools) 包含模拟测试、界面检查及打包脚本。
- [runtime](runtime) 与 [ui/vendor](ui/vendor) 存放运行组件。第三方授权见 [许可证](licenses)、[字符映射](ui/vendor/pdf/cmaps/LICENSE) 和 [字体授权](ui/vendor/pdf/standard_fonts)。
- [微信](https://apps.apple.com/cn/app/微信/id414478124)和[支付宝](https://apps.apple.com/cn/app/支付宝-你的生活伙伴/id333206289)图标取自各自的 App Store 页面，用于标明账单来源。相关标识归各自权利人所有。

</details>
