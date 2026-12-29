import AppKit
import WebKit
import UniformTypeIdentifiers

final class LedgerApplication: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, NSWindowDelegate {
    var window: NSWindow?
    var web: WKWebView?
    var bridge: LedgerBridge?
    let checking = CommandLine.arguments.dropFirst().first == "--check"
    var test: Diagnostics?
    var status: Int32 = 1
    var shuttingDown = false
    private var uiRoot: URL!
    private var didLoad = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        do {
            guard let assets = Bundle.main.resourceURL else { throw LedgerError("请从完整的合账本应用启动。") }
            uiRoot = assets.appendingPathComponent("ui",isDirectory:true)
            let home = uiRoot.appendingPathComponent("index.html")
            let template = assets.appendingPathComponent("银行卡流水模板.xlsx")
            guard FileManager.default.fileExists(atPath:home.path) else { throw LedgerError("应用文件不完整，请重新下载。") }
            let root = try LocalFiles.newRoot(check:checking)
            let keys = LocalKeys(testing:checking,testKeychain:checking && CommandLine.arguments.contains("--keychain"))
            let files = try LocalFiles(root:root,template:template)
            if checking {
                let checks = Diagnostics(root:root,keys:keys)
                test = checks
                try checks.native(files:files,template:template)
            }
            let bridge = LedgerBridge(files:files,keys:keys,home:home,checking:checking)
            self.bridge = bridge
            makeMenu()
            let config = WKWebViewConfiguration()
            config.websiteDataStore = .nonPersistent()
            config.preferences.javaScriptCanOpenWindowsAutomatically = false
            config.preferences.isFraudulentWebsiteWarningEnabled = false
            config.defaultWebpagePreferences.allowsContentJavaScript = true
            config.mediaTypesRequiringUserActionForPlayback = .all
            let userContent = config.userContentController
            userContent.addScriptMessageHandler(bridge,contentWorld:.page,name:"hezhang")
            if files.dark {
                userContent.addUserScript(WKUserScript(source:"window.initialLedgerTheme='dark';",injectionTime:.atDocumentStart,forMainFrameOnly:true))
            }
            let bounds = NSScreen.main?.visibleFrame ?? NSRect(x:0,y:0,width:1400,height:920)
            let width = min(1380,max(740,bounds.width-40))
            let height = min(900,max(560,bounds.height-72))
            let size = checking ? NSSize(width:1240,height:784) : NSSize(width:width,height:height)
            let win = NSWindow(contentRect:NSRect(origin:.zero,size:size),
                styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
            win.isReleasedWhenClosed = false
            win.isRestorable = false
            win.isExcludedFromWindowsMenu = checking
            win.title = "合账本"
            win.contentMinSize = NSSize(width:min(width,900),height:min(height,590))
            win.center()
            win.delegate = self
            window = win
            let view = WKWebView(frame:NSRect(origin:.zero,size:size),configuration:config)
            view.allowsBackForwardNavigationGestures = false
            view.allowsMagnification = false
            view.isInspectable = false
            view.navigationDelegate = self
            view.uiDelegate = self
            view.autoresizingMask = [.width,.height]
            win.contentView = view
            web = view
            bridge.view = view
            bridge.themeChanged = { [weak self] dark in self?.appearance(dark) }
            appearance(files.dark)
            if checking {
                win.alphaValue = 0
                win.orderBack(nil)
                DispatchQueue.main.asyncAfter(deadline:.now()+75) { [weak self] in
                    self?.fail("界面自检超时。")
                }
            } else {
                win.makeKeyAndOrderFront(nil)
                win.makeFirstResponder(view)
                NSApp.activate(ignoringOtherApps:true)
            }
            view.loadFileURL(home,allowingReadAccessTo:uiRoot)
        } catch {
            fail((error as? LedgerError)?.message ?? "启动失败。请确认应用完整，并检查当前用户的存储权限。")
        }
    }
    func appearance(_ dark: Bool) {
        window?.appearance = NSAppearance(named:dark ? .darkAqua:.aqua)
        let color = dark ? NSColor(srgbRed:0.106,green:0.11,blue:0.11,alpha:1) :
                           NSColor(srgbRed:0.973,green:0.969,blue:0.953,alpha:1)
        window?.backgroundColor = color
        web?.underPageBackgroundColor = color
    }
    func applicationShouldHandleReopen(_ sender: NSApplication,hasVisibleWindows flag: Bool) -> Bool {
        if !flag { window?.makeKeyAndOrderFront(nil) }
        return true
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if (bridge?.operations ?? 0)>0 { NSSound.beep(); return false }
        return true
    }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if !checking && !shuttingDown && (bridge?.operations ?? 0)>0 { NSSound.beep(); return .terminateCancel }
        return .terminateNow
    }
    func applicationWillTerminate(_ notification: Notification) {
        web?.configuration.userContentController.removeScriptMessageHandler(forName:"hezhang",contentWorld:.page)
    }
    func finishCheck(_ ok: Bool, _ message: String) {
        guard !shuttingDown else { return }
        shuttingDown = true
        status = ok ? 0 : 1
        // An accessory self-check can finish before the first user event arrives.
        // Finish synchronously so no AppKit event is required for CI to exit.
        test?.finish()
        print("HeZhang Mac check",ok ? "PASS":"FAIL",message)
        fflush(stdout)
        Darwin.exit(status)
    }
    func fail(_ message: String) {
        if checking { finishCheck(false,message);return }
        guard !shuttingDown else { return }
        shuttingDown = true
        let alert = NSAlert()
        alert.messageText = "合账本"
        alert.informativeText = message
        alert.addButton(withTitle:"退出")
        alert.runModal()
        NSApp.terminate(nil)
    }
    func webView(_ webView: WKWebView,decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy)->Void) {
        let allowed = !didLoad && action.targetFrame?.isMainFrame == true && bridge?.local(action.request.url) == true
        decisionHandler(allowed ? .allow:.cancel)
    }
    func webView(_ webView: WKWebView,didFinish navigation: WKNavigation!) {
        didLoad = true
        if let test {
            test.interface(webView) { [weak self] ok, message in self?.finishCheck(ok,message) }
        } else {
            checkStartup(0)
        }
    }
    private func checkStartup(_ count: Int) {
        web?.evaluateJavaScript("document.documentElement.dataset.ready || ''") { [weak self] value, _ in
            guard let self, !self.shuttingDown else { return }
            if let ready = value as? String, ["desktop","failed"].contains(ready) { return }
            if count > 150 && self.bridge?.operations == 0 {
                self.fail("界面未能连接本机存储。请使用 macOS 14 或更新版本，并更新系统 WebKit。")
                return
            }
            DispatchQueue.main.asyncAfter(deadline:.now()+0.3) { self.checkStartup(count+1) }
        }
    }
    func webView(_ webView: WKWebView,didFail navigation: WKNavigation!,withError error: Error) { fail("无法打开合账本界面。") }
    func webView(_ webView: WKWebView,didFailProvisionalNavigation navigation: WKNavigation!,withError error: Error) { fail("无法加载本机界面。") }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { fail("本机界面意外退出，请重新打开合账本。") }

    func webView(_ webView: WKWebView,runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo,completionHandler: @escaping ([URL]?)->Void) {
        guard !checking,frame.isMainFrame,bridge?.local(webView.url) == true,let window else { completionHandler(nil);return }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.title = parameters.allowsMultipleSelection ? "选择账单文件" : "选择加密备份"
        let types = parameters.allowsMultipleSelection ? LocalFiles.types.sorted() : ["hzbook"]
        panel.allowedContentTypes = types.compactMap { UTType(filenameExtension:$0) }
        panel.beginSheetModal(for:window) { completionHandler($0 == .OK ? panel.urls:nil) }
    }
    func webView(_ webView: WKWebView,requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo,type: WKMediaCaptureType,decisionHandler: @escaping (WKPermissionDecision)->Void) {
        decisionHandler(.deny)
    }
}

let application = NSApplication.shared
let delegate = LedgerApplication()
application.delegate = delegate
application.setActivationPolicy(delegate.checking ? .accessory:.regular)
application.run()
if delegate.checking { delegate.finishCheck(false,"Unexpected shutdown") }
