import Foundation
import Security
import CryptoKit

// The macOS login Keychain holds only a random per-ledger key. Portable .hzbook
// files use the shared, passphrase-based Windows/Mac implementation in ui/storage.js.
final class LocalKeys {
    private let service: String
    private let memoryOnly: Bool
    private var cache: [UUID:SymmetricKey] = [:]
    private var created: [UUID] = []
    private let testing: Bool

    init(testing: Bool = false, testKeychain: Bool = false) {
        self.testing = testing
        memoryOnly = testing && !testKeychain
        service = "io.github.damaojuan.HeZhang.local.v1" + (testing ? ".test." + UUID().uuidString : "")
    }
    private func query(_ id: UUID) -> [String:Any] {
        [kSecClass as String:kSecClassGenericPassword, kSecAttrService as String:service,
         kSecAttrAccount as String:id.uuidString, kSecAttrSynchronizable as String:false]
    }
    func create() throws -> (UUID,SymmetricKey) {
        let id = UUID(), key = SymmetricKey(size:.bits256)
        if !memoryOnly {
            var item = query(id)
            item[kSecAttrLabel as String] = testing ? "合账本临时自检" : "合账本 · 本机账本"
            item[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
            guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else {
                throw LedgerError("无法在登录钥匙串中保存密钥。请先解锁钥匙串，账本尚未写入。")
            }
            created.append(id)
        }
        cache[id] = key
        return (id,key)
    }
    func key(_ id: UUID) throws -> SymmetricKey {
        if let value = cache[id] { return value }
        guard !memoryOnly else { throw LedgerError("未找到自检密钥。") }
        var item = query(id)
        item[kSecReturnData as String] = true
        item[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(item as CFDictionary,&result)
        guard status == errSecSuccess, let bytes = result as? Data, bytes.count == 32 else {
            throw LedgerError("无法从当前 Mac 的登录钥匙串获取密钥，请检查访问权限，或从独立备份恢复。")
        }
        let key = SymmetricKey(data:bytes)
        cache[id] = key
        return key
    }
    func purgeTestKeys() {
        guard testing && !memoryOnly else { return }
        for id in created { SecItemDelete(query(id) as CFDictionary) }
        created.removeAll()
    }
    func clearTestCache() {
        if testing && !memoryOnly { cache.removeAll() }
    }
    deinit { purgeTestKeys() }
}

final class Vault {
    private let dir: URL
    private let current: URL
    private let previous: URL
    private let keys: LocalKeys
    private var observed: Disk.Stamp?
    private var opened = false
    private var canRotate = false
    private var activeID: UUID?
    private(set) var revision = 0
    private static let limit = 40*1024*1024
    private static let magic = Data("HeZhang-Mac-v1\n".utf8)

    init(_ files: LocalFiles, keys: LocalKeys) {
        self.keys = keys
        dir = files.data
        current = dir.appendingPathComponent("ledger.bin")
        previous = dir.appendingPathComponent("previous.bin")
    }
    func read(older: Bool = false) throws -> String {
        try Disk.requireDirectory(dir)
        let url = older ? previous : current
        if !older {
            canRotate = false
            opened = false
            observed = try Disk.stamp(current)
            opened = true
            activeID = nil
        }
        guard let stamp = try Disk.stamp(url) else {
            if older { throw LedgerError("没有可用的上一版账本。") }
            if try Disk.info(previous) != nil { throw LedgerError("未找到当前账本，仍保留了上一版。") }
            return ""
        }
        let data = try Disk.read(url,maxBytes:Self.limit+512,expected:stamp)
        let end = Self.magic.count+36
        let failure = LedgerError("无法验证本机账本，原文件已保留。可读取上一版或从独立备份恢复。")
        guard data.starts(with:Self.magic), data.count > end+28,
              let name = String(data:data[Self.magic.count..<end],encoding:.utf8),
              let id = UUID(uuidString:name) else { throw failure }
        let key = try keys.key(id)
        guard let box = try? AES.GCM.SealedBox(combined:data.dropFirst(end)),
              let bytes = try? AES.GCM.open(box, using:key, authenticating:data.prefix(end)),
              let text = String(data:bytes,encoding:.utf8), text.hasPrefix("{") else { throw failure }
        if !older {
            guard stamp == observed else { throw LedgerError("账本已变动，请重新打开。") }
            activeID = id
            canRotate = true
        }
        return text
    }
    func save(_ text: String, revision client: Int) throws {
        let changed = LedgerError("账本已被修改，请重新打开后再试。")
        guard opened, client == revision, try Disk.stamp(current) == observed else { throw changed }
        guard text.hasPrefix("{"), text.utf8.count <= Self.limit,
              let value = try? JSONSerialization.jsonObject(with:Data(text.utf8)) as? [String:Any],
              value["batches"] is [Any] else { throw LedgerError("账本格式不正确或超过 40 MB。") }
        try Disk.requireDirectory(dir)
        try Disk.requireFileOrMissing(current)
        try Disk.requireFileOrMissing(previous)
        let id: UUID, key: SymmetricKey
        if let selected = activeID {
            id = selected
            key = try keys.key(selected)
        } else {
            (id,key) = try keys.create()
            activeID = id
        }
        let header = Self.magic + Data(id.uuidString.utf8)
        let box = try AES.GCM.seal(Data(text.utf8),using:key,authenticating:header)
        guard let sealed = box.combined else { throw LedgerError("无法加密账本。") }
        // Write only ciphertext, preserve an unreadable current file separately.
        if let seen = observed {
            let old = try Disk.read(current,maxBytes:Self.limit+512,expected:seen)
            let destination = canRotate ? previous : dir.appendingPathComponent("unreadable-" + UUID().uuidString + ".bin")
            try Disk.write(old,to:destination,replace:canRotate)
        }
        guard try Disk.stamp(current) == observed else { throw changed }
        try Disk.write(header+sealed,to:current)
        observed = try Disk.stamp(current)
        revision += 1
        canRotate = true
    }
}
