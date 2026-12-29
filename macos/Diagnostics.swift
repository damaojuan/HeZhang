import Foundation
import AppKit
import WebKit

final class Diagnostics {
    let root: URL
    let keys: LocalKeys
    init(root: URL, keys: LocalKeys) {
        self.root = root
        self.keys = keys
    }
    private func check(_ passed: Bool, _ part: String) throws {
        guard passed else { throw LedgerError("自检未通过 · " + part) }
    }
    private func rejects(_ label: String, _ block: () throws -> Void) throws {
        do { try block() } catch { return }
        throw LedgerError("未拦截无效操作 · " + label)
    }
    private let mockPDF = ProcessInfo.processInfo.environment["HEZHANG_TEST_PDF"] ?? ""
    func native(files: LocalFiles, template: URL) throws {
        let privateRoot = root.appendingPathComponent("fixture",isDirectory:true)
        let sample = try LocalFiles(root:privateRoot,template:template)
        let v = Vault(sample,keys:keys)
        let one = #"{"batches":[],"note":"月光咖啡"}"#, two = #"{"batches":[],"note":"小城花店"}"#
        try check(try v.read().isEmpty,"empty")
        try v.save(one,revision:0)
        keys.clearTestCache()
        try v.save(two,revision:1)
        keys.clearTestCache()
        try check(try v.read() == two,"read current")
        try check(try v.read(older:true) == one,"read previous")
        try rejects("old revision") { try v.save(one,revision:1) }
        try rejects("concurrent writer") { _ = try LocalFiles(root:privateRoot,template:template) }
        let ledger = sample.data.appendingPathComponent("ledger.bin")
        let sealed = try Disk.read(ledger,maxBytes:4096)
        try check(sealed.range(of:Data("小城花店".utf8)) == nil,"plaintext")
        var broken = sealed
        broken[broken.count-1] ^= 1
        try Disk.write(broken,to:ledger)
        try rejects("external change") { try v.save(two,revision:2) }
        let reopened = Vault(sample,keys:keys)
        try rejects("damaged file") { _ = try reopened.read() }
        try check(try reopened.read(older:true) == one,"recovery")
        try reopened.save(one,revision:0)
        try check(try reopened.read() == one,"recovered current")
        try check(try FileManager.default.contentsOfDirectory(atPath:sample.data.path).contains(where:{$0.hasPrefix("unreadable-")}),"preserved damaged file")
        print("Protected save, reopen, revision control and recovery OK")
        let inbox = try sample.folder("incoming")
        try FileManager.default.removeItem(at:inbox)
        try check(try sample.folder("incoming") == inbox,"restore missing inbox")
        try FileManager.default.removeItem(at:inbox)
        try FileManager.default.createSymbolicLink(at:inbox,withDestinationURL:sample.data)
        try rejects("linked inbox") { _ = try sample.folder("incoming") }
        try FileManager.default.removeItem(at:inbox)
        _ = try sample.folder("incoming")
        try rejects("non-allowlisted directory") { _ = try sample.folder("../") }
        let fixture = "交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号\n2026-12-10 11:07:23,商户消费,云间咖啡,咖啡,支出,23.45,零钱,支付成功,fixtureMac1"
        let bytes = Data(("\u{feff}"+fixture).utf8)
        let src = inbox.appendingPathComponent("微信支付.csv")
        try Disk.write(bytes,to:src)
        let link = inbox.appendingPathComponent("链接.csv")
        try FileManager.default.createSymbolicLink(at:link,withDestinationURL:src)
        defer { try? FileManager.default.removeItem(at:link) }
        try rejects("symlink") { _ = try Disk.read(link,maxBytes:4096) }
        func ticket() throws -> String {
            let rows = try sample.list()["files"] as? [[String:Any]]
            guard rows?.count == 1,let id = rows?.first?["ticket"] as? String else { throw LedgerError("收件夹文件选择异常。") }
            return id
        }
        let t = try ticket()
        try check(try sample.readTicket(t) == bytes.base64EncodedString(),"inbox")
        try rejects("consumed ticket") { _ = try sample.readTicket(t) }
        let t2 = try ticket()
        try Disk.write(Data("changed".utf8),to:src)
        try rejects("substitution") { _ = try sample.readTicket(t2) }
        try Disk.write(bytes,to:files.folder("incoming").appendingPathComponent("微信支付.csv"))
        if !mockPDF.isEmpty, let pdf = Data(base64Encoded:mockPDF) {
            try Disk.write(pdf,to:files.folder("incoming").appendingPathComponent("招商银行交易流水-自检.pdf"))
        }
        try files.appearance("dark")
        try check(files.dark,"dark")
        print("Folder boundaries, one-time import and changed files OK")
        try checkVision()
    }
    func checkVision() throws {
        let image = NSImage(size:NSSize(width:900,height:340))
        image.lockFocus()
        NSColor.white.setFill()
        NSBezierPath(rect:NSRect(x:0,y:0,width:900,height:340)).fill()
        let font = NSFont.systemFont(ofSize:50,weight:.medium)
        let style: [NSAttributedString.Key:Any] = [.font:font,.foregroundColor:NSColor.black]
        ("合账本  12月10日  11:07" as NSString).draw(at:NSPoint(x:56,y:212),withAttributes:style)
        ("云间咖啡          -23.45" as NSString).draw(at:NSPoint(x:56,y:84),withAttributes:style)
        image.unlockFocus()
        guard let bytes = image.tiffRepresentation else { throw LedgerError("无法创建测试截图。") }
        let result = try Recognition.recognize(bytes)
        let words = result["words"] as? [[String:Any]] ?? []
        let joined = words.compactMap { $0["t"] as? String }.joined()
        try check(!words.isEmpty && joined.contains("23") && joined.contains("45"),"Vision")
        print("Local Vision screenshot recognition OK")
    }

    func interface(_ view: WKWebView, done: @escaping (Bool,String)->Void) {
        guard let url = Bundle.main.url(forResource:"SelfCheck",withExtension:"js"),
              let code = try? String(contentsOf:url,encoding:.utf8) else { done(false,"Missing self-check"); return }
        let fixture = ProcessInfo.processInfo.environment["HEZHANG_TEST_ARCHIVE"] ?? ""
        view.callAsyncJavaScript(code,arguments:["testArchive":fixture, "testPDF":mockPDF],in:nil,in:.page) { [self] value in
            do {
                let status = try value.get() as? String ?? "unknown WebKit response"
                guard status == "ok" else { done(false,status);return }
                guard let bridge = (NSApp.delegate as? LedgerApplication)?.bridge else { done(false,"Bridge unavailable");return }
                try self.check(bridge.operations == 0 && bridge.lastRevision == (self.mockPDF.isEmpty ? 2 : 3),"save count")
                let files = bridge.files
                try self.check(!files.dark,"persistent theme")
                let backup = try FileManager.default.contentsOfDirectory(at:files.folder("backups"),includingPropertiesForKeys:nil)
                let csv = try FileManager.default.contentsOfDirectory(at:files.folder("exports"),includingPropertiesForKeys:nil)
                try self.check(backup.count == 1 && csv.count == 1,"backup + CSV count")
                let archive = try Disk.read(backup[0],maxBytes:2*1024*1024)
                try self.check(archive.range(of:Data("合账本自检咖啡".utf8)) == nil,"backup ciphertext")
                try self.check(try Disk.read(csv[0],maxBytes:1024*1024).starts(with:[0xef,0xbb,0xbf]),"CSV encoding")
                self.keys.clearTestCache()
                let reopened = Vault(files,keys:self.keys)
                let current = try reopened.read()
                let prior = try reopened.read(older:true)
                try self.check(current.contains("云间咖啡") && prior.contains("合账本自检咖啡"),"native relaunch")
                if !self.mockPDF.isEmpty {
                    try self.check(prior.contains("云间咖啡") && !prior.contains("2030-02-06") &&
                           current.contains("2030-02-06") && current.contains("花店"),"PDF and previous revision")
                    print("CMB PDF file and inbox OK · save, reopen and duplicate prevention OK")
                } else { try self.check(!prior.contains("云间咖啡"),"first revision") }
                if !fixture.isEmpty { print("Portable encrypted backup preview and cancellation OK") }
                done(true,"WKWebView, menu, demo isolation, import, export, previous version, backup and relaunch")
            } catch {
                done(false,(error as? LedgerError)?.message ?? "WKWebView self-check failed: "+error.localizedDescription)
            }
        }
    }
    func finish() {
        keys.purgeTestKeys()
        let t = FileManager.default.temporaryDirectory.resolvingSymlinksInPath()
        guard root.deletingLastPathComponent().resolvingSymlinksInPath().path == t.path,
              root.lastPathComponent.hasPrefix("HeZhang-check-"),
              UUID(uuidString:String(root.lastPathComponent.dropFirst("HeZhang-check-".count))) != nil,
              (try? Disk.requireDirectory(root)) != nil else { return }
        try? FileManager.default.removeItem(at:root)
    }
}
