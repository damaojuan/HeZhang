import AppKit
import Vision
import ImageIO
import UniformTypeIdentifiers

enum Recognition {
    static let maxBytes = 32*1024*1024
    static func bytes(_ url: URL) throws -> Data {
        let value = try url.resourceValues(forKeys:[.isRegularFileKey,.fileSizeKey])
        guard value.isRegularFile == true, let n = value.fileSize, n > 0, n <= maxBytes
        else { throw LedgerError("请选用小于 32 MB 的截图。") }
        let f = try FileHandle(forReadingFrom:url)
        defer { try? f.close() }
        guard let bytes = try f.read(upToCount:maxBytes+1), bytes.count == n else {
            throw LedgerError("读取截图失败，请重新选择图片。")
        }
        return bytes
    }
    static func pasteboard() throws -> Data {
        let board = NSPasteboard.general
        guard let bytes = board.data(forType:.png) ?? board.data(forType:.tiff) else {
            throw LedgerError("剪贴板里没有图片。可以先按 ⇧⌃⌘4 框选账单，再按 ⌘V 粘贴。")
        }
        return bytes
    }
    // Decode a single bounded thumbnail with its orientation applied. Both
    // recognition and the preview use the same pixels. No image is written.
    static func recognize(_ data: Data) throws -> [String:Any] {
        let invalid = LedgerError("请使用清晰的账单截图，每张不超过 32 MB，长图请分段截取。")
        guard data.count <= maxBytes,
              let source = CGImageSourceCreateWithData(data as CFData,nil),
              let type = CGImageSourceGetType(source) as String?,
              [UTType.png, .jpeg, .heic, .tiff].contains(where: { $0.identifier == type }),
              let info = CGImageSourceCopyPropertiesAtIndex(source,0,nil) as? [CFString:Any],
              let width = info[kCGImagePropertyPixelWidth] as? Int, let height = info[kCGImagePropertyPixelHeight] as? Int,
              (32...20_000).contains(width), (32...20_000).contains(height), width*height<=48_000_000
        else { throw invalid }
        let options: [CFString:Any] = [kCGImageSourceCreateThumbnailFromImageAlways:true,
            kCGImageSourceCreateThumbnailWithTransform:true,kCGImageSourceThumbnailMaxPixelSize:4096]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source,0,options as CFDictionary) else { throw invalid }
        let task = VNRecognizeTextRequest()
        task.recognitionLevel = .accurate
        task.recognitionLanguages = ["zh-Hans","en-US"]
        task.usesLanguageCorrection = false
        let handler = VNImageRequestHandler(cgImage:image,options:[:])
        do { try handler.perform([task]) } catch {
            throw LedgerError("Mac 本机文字识别未完成。请换一张截图，或使用原始账单文件。")
        }
        var words: [[String:Any]] = []
        for (i,observation) in (task.results ?? []).enumerated() {
            guard i < 4500 else { throw invalid }
            guard let text = observation.topCandidates(1).first?.string, !text.isEmpty else { continue }
            let b = observation.boundingBox
            words.append(["line":i, "t":text, "x":Int(b.minX*CGFloat(image.width)),
                          "y":Int((1-b.maxY)*CGFloat(image.height)), "w":Int(b.width*CGFloat(image.width)),
                          "h":Int(b.height*CGFloat(image.height))])
        }
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(output,UTType.jpeg.identifier as CFString,1,nil) else { throw invalid }
        CGImageDestinationAddImage(destination,image,[kCGImageDestinationLossyCompressionQuality:0.93] as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { throw invalid }
        return ["width":image.width,"height":image.height,"words":words,
                "preview":(output as Data).base64EncodedString()]
    }
}
