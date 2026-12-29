import Foundation
import Darwin

struct LedgerError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}
private let ioFailure = LedgerError("文件操作未完成，请检查可用空间和读写权限。")
private let changed = LedgerError("文件已变动，请重新读取后再试。")
private let unsafeFile = LedgerError("账本目录或文件使用了链接，请改用原位置的普通文件。")

// No path is accepted from JavaScript. All managed directories are owner-only.
// Open with O_NOFOLLOW and check the handle again after reading.
enum Disk {
    static func info(_ url: URL) throws -> stat? {
        var s = stat()
        if lstat(url.path, &s) == 0 { return s }
        if errno == ENOENT { return nil }
        throw ioFailure
    }
    static func isFile(_ s: stat) -> Bool {
        (s.st_mode & S_IFMT) == S_IFREG && s.st_nlink == 1
    }
    static func requireDirectory(_ url: URL) throws {
        guard let s = try info(url), (s.st_mode & S_IFMT) == S_IFDIR, s.st_uid == getuid() else { throw unsafeFile }
    }
    static func makeDirectory(_ url: URL) throws {
        if mkdir(url.path, 0o700) != 0 && errno != EEXIST { throw ioFailure }
        try requireDirectory(url)
        if chmod(url.path, 0o700) != 0 { throw ioFailure }
    }
    static func requireFileOrMissing(_ url: URL) throws {
        if let s = try info(url), !isFile(s) || s.st_uid != getuid() { throw unsafeFile }
    }
    struct Stamp: Equatable {
        let inode: ino_t
        let device: dev_t
        let length: off_t
        let modified: timespec
        let changedAt: timespec
        init(_ s: stat) {
            inode = s.st_ino; device = s.st_dev; length = s.st_size
            modified = s.st_mtimespec; changedAt = s.st_ctimespec
        }
        static func ==(a: Stamp, b: Stamp) -> Bool {
            a.inode == b.inode && a.device == b.device && a.length == b.length &&
            a.modified.tv_sec == b.modified.tv_sec && a.modified.tv_nsec == b.modified.tv_nsec &&
            a.changedAt.tv_sec == b.changedAt.tv_sec && a.changedAt.tv_nsec == b.changedAt.tv_nsec
        }
    }
    static func stamp(_ url: URL) throws -> Stamp? {
        guard let s = try info(url) else { return nil }
        guard isFile(s), s.st_uid == getuid() else { throw unsafeFile }
        return Stamp(s)
    }
    static func read(_ url: URL, maxBytes: Int, expected: Stamp? = nil) throws -> Data {
        try requireDirectory(url.deletingLastPathComponent())
        guard let seen = try stamp(url), seen.length > 0, seen.length <= maxBytes,
              expected == nil || seen == expected else { throw changed }
        let fd = Darwin.open(url.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
        guard fd >= 0 else { throw ioFailure }
        let file = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? file.close() }
        var s = stat()
        guard fstat(fd, &s) == 0, isFile(s), Stamp(s) == seen else { throw changed }
        var bytes = Data()
        while bytes.count < seen.length {
            guard let part = try file.read(upToCount: min(1_048_576, Int(seen.length)-bytes.count)),
                  !part.isEmpty else { throw changed }
            bytes.append(part)
        }
        guard fstat(fd, &s) == 0, isFile(s), Stamp(s) == seen, try stamp(url) == seen else { throw changed }
        return bytes
    }
    static func write(_ data: Data, to target: URL, replace: Bool = true) throws {
        let dir = target.deletingLastPathComponent()
        try requireDirectory(dir)
        try requireFileOrMissing(target)
        guard !data.isEmpty else { throw ioFailure }
        let temp = dir.appendingPathComponent(".hz-" + UUID().uuidString + ".part")
        let fd = Darwin.open(temp.path, O_CREAT | O_EXCL | O_WRONLY | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard fd >= 0 else { throw ioFailure }
        var moved = false
        defer { if !moved { _ = unlink(temp.path) } }
        let file = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        try file.write(contentsOf: data)
        try file.synchronize()
        try file.close()
        try requireFileOrMissing(target)
        if replace {
            guard Darwin.rename(temp.path, target.path) == 0 else { throw ioFailure }
        } else {
            guard renamex_np(temp.path, target.path, UInt32(RENAME_EXCL)) == 0 else { throw ioFailure }
        }
        moved = true
    }
}

final class LocalFiles {
    static let maxFile = 24 * 1024 * 1024
    static let types: Set<String> = ["csv","xlsx","tsv","txt","pdf","zip"]
    let root: URL
    let data: URL
    private let inbox: URL
    private let dirs: [String:URL]
    private var tickets: [String:(URL,Disk.Stamp)] = [:]
    private var lockFD: Int32 = -1

    static func newRoot(check: Bool) throws -> URL {
        if check {
            return FileManager.default.temporaryDirectory.appendingPathComponent("HeZhang-check-" + UUID().uuidString, isDirectory:true)
        }
        let support = try FileManager.default.url(for:.applicationSupportDirectory, in:.userDomainMask, appropriateFor:nil, create:true)
        return support.appendingPathComponent("HeZhang", isDirectory:true)
    }
    init(root: URL, template: URL) throws {
        self.root = root
        data = root.appendingPathComponent("data",isDirectory:true)
        inbox = root.appendingPathComponent("incoming",isDirectory:true)
        let templates = root.appendingPathComponent("templates",isDirectory:true)
        dirs = ["root":root,"incoming":inbox,"backups":root.appendingPathComponent("backups",isDirectory:true),
                "exports":root.appendingPathComponent("exports",isDirectory:true),"cardTemplate":templates]
        try Disk.makeDirectory(root)
        for dir in [data]+Array(dirs.values) { try Disk.makeDirectory(dir) }
        let lock = root.appendingPathComponent(".ledger.lock")
        try Disk.requireFileOrMissing(lock)
        let fd = Darwin.open(lock.path, O_CREAT | O_RDWR | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard fd >= 0 else { throw ioFailure }
        var s = stat()
        guard fstat(fd,&s) == 0, Disk.isFile(s), flock(fd, LOCK_EX | LOCK_NB) == 0 else {
            Darwin.close(fd)
            throw LedgerError("合账本已打开，请切换到已有窗口。")
        }
        lockFD = fd
        let copy = templates.appendingPathComponent("银行卡流水模板.xlsx")
        if try Disk.info(copy) == nil {
            try Disk.write(Data(contentsOf: template), to:copy, replace:false)
        }
    }
    deinit { if lockFD >= 0 { Darwin.close(lockFD) } }
    func folder(_ key: String) throws -> URL {
        try Disk.requireDirectory(root)
        guard let dir = dirs[key] else { throw LedgerError("找不到指定的账本目录。") }
        // A user can move the inbox to the Trash while the app is open.
        // Restore only an absent folder. Never follow or replace a link.
        if key == "incoming", try Disk.info(dir) == nil { try Disk.makeDirectory(dir) }
        try Disk.requireDirectory(dir)
        return dir
    }
    var dark: Bool {
        (try? Disk.read(data.appendingPathComponent("appearance.txt"),maxBytes:16)) == Data("dark".utf8)
    }
    func appearance(_ theme: String) throws {
        guard theme == "light" || theme == "dark" else { throw LedgerError("无效的外观选项。") }
        try Disk.write(Data(theme.utf8),to:data.appendingPathComponent("appearance.txt"))
    }
    func export(_ text: String, csv: Bool) throws -> String {
        guard !text.isEmpty && text.utf8.count <= 80*1024*1024 else { throw LedgerError("导出内容为空或过大。") }
        if !csv {
            guard let json = try? JSONSerialization.jsonObject(with:Data(text.utf8)) as? [String:String],
                  Set(json.keys) == Set(["format","salt","iv","box"]), json["format"] == "hezhang/v1",
                  let box = json["box"], !box.isEmpty else { throw LedgerError("备份文件格式错误。") }
        }
        let f = DateFormatter()
        f.locale = Locale(identifier:"en_US_POSIX"); f.dateFormat = "yyyyMMdd-HHmmss-SSS"
        let name = (csv ? "合账本-明细-" : "合账本-备份-") + f.string(from:Date()) + "-" +
            String(UUID().uuidString.prefix(6)) + (csv ? ".csv" : ".hzbook")
        let dir = try folder(csv ? "exports" : "backups")
        try Disk.write(Data(text.utf8), to:dir.appendingPathComponent(name), replace:false)
        return name
    }
    func list() throws -> [String:Any] {
        tickets.removeAll()
        let dir = try folder("incoming")
        var rows: [[String:Any]] = []
        let f = DateFormatter()
        f.locale = Locale(identifier:"en_US_POSIX"); f.dateFormat = "yyyy-MM-dd HH:mm:ss"
        for url in try FileManager.default.contentsOfDirectory(at:dir,includingPropertiesForKeys:nil,options:[.skipsHiddenFiles]) {
            let name = url.lastPathComponent
            guard !name.hasPrefix("."), !name.hasPrefix("~$"), Self.types.contains(url.pathExtension.lowercased()),
                  let s = try Disk.info(url), Disk.isFile(s), s.st_uid == getuid() else { continue }
            if rows.count >= 500 {
                tickets.removeAll()
                throw LedgerError("收件夹超过 500 份文件，请将往期原件分到子文件夹。")
            }
            let id = UUID().uuidString
            if s.st_size > 0 && s.st_size <= Self.maxFile { tickets[id] = (url,Disk.Stamp(s)) }
            let when = Date(timeIntervalSince1970:Double(s.st_mtimespec.tv_sec))
            rows.append(["ticket":id,"name":name,"size":Int(s.st_size),"modified":f.string(from:when)])
        }
        return ["folder":dir.path,"files":rows]
    }
    func readTicket(_ id: String) throws -> String {
        _ = try folder("incoming")
        guard let (url,stamp) = tickets.removeValue(forKey:id) else {
            throw LedgerError("文件选择已过期，请重新读取收件夹。")
        }
        return try Disk.read(url,maxBytes:Self.maxFile,expected:stamp).base64EncodedString()
    }
}
