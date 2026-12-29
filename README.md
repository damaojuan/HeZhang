# 合账本

一款在 Windows 本机运行的个人账本。把微信、支付宝和银行卡的流水放在一起，算清当月的个人净支出，也能看出哪张卡花得最多。

![合账本总览，展示模拟账本的月度趋势、分类和用卡排行](docs/overview.png)

> 截图与「演示账本」使用虚构交易。首次启动时，个人账本为空。程序不需要银行登录凭据。

## 一笔消费只算一次

假如在微信用银行卡付了 120 元，银行也有一条 120 元的扣款记录。核对后保留微信的商品信息，将银行流水作为付款凭证，支出仍是 120 元。朋友转回 40 元，关联垫付后，个人净支出就是 80 元。

- **合并与核对**　支持平台付款和银行扣款去重、一笔扣款对应多个订单、组合付款。证据不足的记录留待确认，合并可以撤回。
- **多卡管理**　可登记储蓄卡和信用卡。根据银行、卡种和尾号匹配，遇到同尾号或信息缺失时可手动指定。
- **收支总览**　可选单月、近 3 个月、近半年或近一年。用卡排行可切换个人净支出和刷卡金额，点选银行卡可查看明细。
- **离线导入**　支持微信与支付宝对账表、通用银行表格、招行一卡通文字版 PDF，以及用户选择的账单截图。不会自动登录任何支付平台。

[使用说明](docs/guide.md)　·　[空白银行卡模板](templates/银行卡流水模板.xlsx)　·　[银行卡管理预览](docs/cards.png)　·　[深色模式预览](docs/dark.png)

## 开始使用

**使用空白版压缩包**　全部解压到一个可以写入的新文件夹，双击 `合账本.exe`。保留整个文件夹，下次打开同一个程序。也可以先打开 `快速上手.html` 查看离线图解。

**从源码构建**　使用 Windows 10 或 11 x64、.NET Framework 4.8 和 Microsoft Edge WebView2 运行时。在项目根目录打开 PowerShell，关闭本项目的运行窗口后执行以下命令。构建使用系统的 C# 编译器和仓库内的 WebView2 组件。

```powershell
.\native\build.ps1
.\合账本.exe
```

初次使用时，在「支付方式」添加常用银行卡，只填写本人卡号后四位。然后导入同一期间的各平台流水，仔细核对收支方向。遇到特殊表头，可用「导入账单」里的空白模板整理。请将模板另存一份。

## 数据放在哪里

| 路径 | 内容 |
| --- | --- |
| `data/` | 当前 Windows 用户保护的本地账本、上一版和外观偏好 |
| `incoming/` | 自行放入的账单原件 |
| `backups/` | 带独立口令的账本备份 |
| `exports/` | 明文 CSV |
| `outputs/` | 可编辑的模板副本 |
| `.webview/` 和 `work/` | 界面缓存、构建与测试临时文件 |

以上目录都不纳入 Git。请勿强制提交真实账单或把使用过的应用文件夹发给别人。换机或重装系统前，请在「数据与备份」创建加密备份，另外保存并记住口令。备份恢复会替换目标账本。

## 测试与打包

日常使用不依赖 Node.js。单元测试需要 Node.js 22 或更高版本。可选界面测试使用本机 Edge、Playwright 和 JSZip，截图保存到 `work/screenshots/`。

```powershell
node --test tests/*.test.js
node tools/volume.mjs

# 可选界面测试
npm install --ignore-scripts --no-package-lock
npm run test:ui

# 在独立的临时目录运行桌面自检
$check = Start-Process -FilePath '.\合账本.exe' -ArgumentList '--check' -WindowStyle Hidden -Wait -PassThru
$check.ExitCode

# 从已提交的源码生成供分发的空白包
.\tools\package.ps1
```

桌面自检使用模拟数据，测试窗口缩放、主题、加密读写、账单导入和核对。退出码 0 表示完成。若要使用截图识别，请在 Windows 中安装简体中文文字识别功能。

## 项目结构

- `native/` 包含 WinForms 宿主、本机存储、截图识别与构建脚本。
- `ui/` 包含界面、账单解析、匹配和统计，使用原生 JavaScript 模块。
- `tests/` 和 `tools/` 包含模拟测试、界面检查及打包脚本。
- `runtime/`、`ui/vendor/` 包含运行组件。第三方授权见 [licenses](licenses)、[字符映射](ui/vendor/pdf/cmaps/LICENSE) 和 [字体授权](ui/vendor/pdf/standard_fonts)。
