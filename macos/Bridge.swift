import AppKit
import WebKit
import UniformTypeIdentifiers

// One private page can invoke this finite set of operations. The renderer
// cannot supply filesystem paths, shell commands, or an arbitrary URL.
final class LedgerBridge: NSObject, WKScriptMessageHandlerWithReply {
    let files: LocalFiles
    let vault: Vault
    let home: URL
    let checking: Bool
    weak var view: WKWebView?
    var selecting = false
    private let io = DispatchQueue(label:"io.github.damaojuan.HeZhang.files",qos:.userInitiated)
    private(set) var operations = 0
    var lastRevision = 0
    var themeChanged: ((Bool)->Void)?

    init(files: LocalFiles, keys: LocalKeys, home: URL, checking: Bool) {
        self.files = files
        self.vault = Vault(files,keys:keys)
        self.home = home
        self.checking = checking
        super.init()
    }

    func local(_ url: URL?) -> Bool {
        guard let url, url.isFileURL, url.query == nil, url.fragment == nil,
              url.host == nil || url.host == "" || url.host == "localhost" else { return false }
        return url.resolvingSymlinksInPath().path == home.resolvingSymlinksInPath().path
    }
    private func storage(_ op: String, _ body: String, _ rev: Int) throws -> Any {
        try Disk.requireDirectory(files.root)
        switch op {
        case "read": return try vault.read()
        case "previous": return try vault.read(older:true)
        case "save": try vault.save(body,revision:rev); return true
        case "csv","backup": return try files.export(body,csv:op == "csv")
        case "location": return files.root.path
        case "appearance": try files.appearance(body); return true
        case "inbox": return try files.list()
        case "inboxRead": return try files.readTicket(body)
        default: throw LedgerError("不支持的操作。")
        }
    }

    typealias Reply = (Any?, String?)->Void
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping Reply) {
        guard message.name == "hezhang", message.frameInfo.isMainFrame,
              let view, message.webView === view, local(view.url), local(message.frameInfo.request.url),
              let payload = message.body as? [String:Any],
              let id = payload["id"] as? Int, id > 0, let rev = payload["rev"] as? Int, rev >= 0,
              let op = payload["op"] as? String, op.utf8.count < 32,
              let body = payload["body"] as? String, body.utf8.count <= 80*1024*1024 else {
            replyHandler(nil,"无效的本机请求。")
            return
        }
        operations += 1
        let finish: (Any?, Error?, Int?)->Void = { [self] value, error, revision in
            if let rev = revision { lastRevision = max(lastRevision,rev) }
            operations -= 1
            if error == nil && op == "appearance" { themeChanged?(body == "dark") }
            var result: [String:Any] = ["id":id,"rev":lastRevision,"value":value ?? NSNull()]
            if let error {
                result["error"] = (error as? LedgerError)?.message ?? "文件操作未完成，请检查可用空间和访问权限。"
            }
            replyHandler(result,nil)
        }
        if op == "copyInbox" {
            do {
                guard !checking else { throw LedgerError("自检不使用系统剪贴板。") }
                let path = try files.folder("incoming").path
                let board = NSPasteboard.general
                board.clearContents()
                guard board.setString(path,forType:.string) else { throw LedgerError("路径未能复制，请点「在访达中打开」。") }
                finish(true,nil,nil)
            } catch { finish(nil,error,nil) }
        } else if op == "folder" {
            do {
                guard !checking, NSWorkspace.shared.open(try files.folder(body)) else { throw LedgerError("无法在访达中打开文件夹。") }
                finish(true,nil,nil)
            } catch { finish(nil,error,nil) }
        } else if op == "capture" || op == "pasteImage" {
            guard !selecting else { finish(nil,LedgerError("请等待上一张图片识别完成。"),nil); return }
            selecting = true
            picture(pick:op == "capture") { [self] value, error in
                selecting = false
                finish(value,error,nil)
            }
        } else {
            io.async { [self] in
                let result = Result { try self.storage(op,body,rev) }
                let revision = vault.revision
                DispatchQueue.main.async {
                    switch result {
                    case .success(let value): finish(value,nil,revision)
                    case .failure(let error): finish(nil,error,revision)
                    }
                }
            }
        }
    }

    private func picture(pick: Bool, done: @escaping (Any?, Error?)->Void) {
        func readImage(_ produce: @escaping () throws -> Data) {
            DispatchQueue.global(qos:.userInitiated).async {
                do {
                    let output = try Recognition.recognize(produce())
                    DispatchQueue.main.async { done(output,nil) }
                } catch {
                    DispatchQueue.main.async { done(nil,error) }
                }
            }
        }
        if checking {
            done(nil,nil) // Never read the clipboard or show a dialog in CI.
        } else if !pick {
            do {
                let bytes = try Recognition.pasteboard()
                readImage { bytes }
            } catch { done(nil,error) }
        } else if let win = view?.window {
            let panel = NSOpenPanel()
            panel.title = "选择微信账单截图"
            panel.canChooseDirectories = false
            panel.allowsMultipleSelection = false
            panel.allowedContentTypes = [.png,.jpeg,.heic,.tiff]
            panel.beginSheetModal(for:win) { response in
                guard response == .OK, let url = panel.url else { done(nil,nil); return }
                readImage { try Recognition.bytes(url) }
            }
        } else { done(nil,nil) }
    }
}
