import Foundation
import PDFKit

// A second text reader for PDFs that WebKit/PDF.js cannot decode. Only bytes
// supplied by the existing file picker, drop zone or inbox are accepted.
// The shared bank parser still verifies the currency, columns, totals and card.
enum StatementPDF {
    private static let invalid = LedgerError("无法打开 PDF。请先用 Mac「预览」确认文件能打开，并检查是否已完整下载。")
    private static let large = LedgerError("PDF 内容过多，请按月分开导出再试。")
    private static let unreadable = LedgerError("无法定位 PDF 文字。请用「预览」检查能否选中交易日期和金额，或导出银行表格。")

    static func extract(_ message: String) throws -> [String:Any] {
        guard message.utf8.count <= 32*1024*1024+16384,
              let input = try? JSONSerialization.jsonObject(with:Data(message.utf8)) as? [String:String],
              let encoded = input["data"], let password = input["password"], password.utf8.count <= 4096,
              let data = Data(base64Encoded:encoded), data.count <= LocalFiles.maxFile,
              data.starts(with:Data("%PDF-".utf8)), let document = PDFDocument(data:data)
        else { throw invalid }
        if document.isLocked && (password.isEmpty || !document.unlock(withPassword:password)) {
            return ["locked":true]
        }
        guard !document.isLocked else { return ["locked":true] }
        guard document.allowsCopying else { throw LedgerError("此 PDF 限制复制文字，请向银行获取允许复制的对账单或表格。") }
        guard document.pageCount > 0 else { throw invalid }
        guard document.pageCount <= 300 else { throw large }
        var characters = 0, fields = 0
        var pages: [[[Any]]] = []
        for i in 0..<document.pageCount {
            let runs: [[Any]] = try autoreleasepool {
                guard let page = document.page(at:i) else { throw invalid }
                let count = page.numberOfCharacters
                guard count > 0 else { return [] }
                guard count <= 100_000, characters <= 2_000_000-count else { throw large }
                characters += count
                return try segments(page,count:count)
            }
            fields += runs.count
            guard fields <= 145_000 else { throw large }
            pages.append(runs)
        }
        guard fields > 0 else {
            throw LedgerError("没有读到可选中的交易文字。扫描件或图片版 PDF 请改用银行导出的文字版 PDF 或表格。")
        }
        return ["pages":pages]
    }

    // PDFKit exposes page-space character bounds, with the origin at the
    // bottom left, like PDF.js. Preserve gaps between fields and wrapped rows.
    private static func segments(_ page: PDFPage, count: Int) throws -> [[Any]] {
        guard let string = page.string else { throw unreadable }
        let text = string as NSString
        guard count == text.length else { throw unreadable }
        var runs: [[Any]] = []
        var start = 0, end = 0
        var box = CGRect.null
        func flush() {
            if end > start && !box.isNull {
                let value = text.substring(with:NSRange(location:start,length:end-start))
                runs.append([value,Double(box.minX),Double(box.midY),Double(box.width),Double(box.height)])
            }
            box = .null
        }
        var index = 0
        while index < count {
            let piece = text.rangeOfComposedCharacterSequence(at:index)
            let next = NSMaxRange(piece)
            guard piece.location == index, next > index, next <= count else { throw unreadable }
            let unit = text.character(at:index)
            if unit <= 32 || [0x00A0,0x200B,0x3000,0xFEFF].contains(Int(unit)) {
                flush()
                index = next
                continue
            }
            let b = page.characterBounds(at:index).standardized
            // Never silently drop a price digit or a minus sign.
            guard !b.isNull, b.width.isFinite, b.height.isFinite, b.minX.isFinite, b.minY.isFinite,
                  abs(b.minX)<1e6, abs(b.minY)<1e6, b.width<1e5, b.height<1e5 else { throw unreadable }
            if !box.isNull {
                let scale = max(3,min(box.height,b.height))
                if abs(b.midY-box.midY) > max(1.5,scale*0.25) ||
                   b.minX-box.maxX > max(1.5,scale*0.45) || b.minX < box.minX-1.5 {
                    flush()
                }
            }
            if box.isNull { start = index }
            box = box.union(b)
            end = next
            index = next
        }
        flush()
        return runs
    }
}
