// Draw the same two paper slips as ui/mark.svg, with macOS icon margins.
import AppKit
import ImageIO
import UniformTypeIdentifiers

func color(_ rgb: Int) -> CGColor {
    CGColor(srgbRed:CGFloat(rgb >> 16)/255,green:CGFloat((rgb >> 8) & 255)/255,blue:CGFloat(rgb & 255)/255,alpha:1)
}
let dir = URL(fileURLWithPath:CommandLine.arguments[1],isDirectory:true)
for p in [16,32,128,256,512] {
    for scale in [1,2] {
        let size = p*scale
        let ctx = CGContext(data:nil,width:size,height:size,bitsPerComponent:8,bytesPerRow:0,space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
        ctx.translateBy(x:0,y:CGFloat(size))
        ctx.scaleBy(x:CGFloat(size)/1024,y:-CGFloat(size)/1024)
        let tile = CGPath(roundedRect:CGRect(x:100,y:100,width:824,height:824),cornerWidth:184,cornerHeight:184,transform:nil)
        ctx.saveGState()
        ctx.setShadow(offset:CGSize(width:0,height:-9),blur:22,color:CGColor(gray:0,alpha:0.23))
        ctx.setFillColor(color(0x24241F)); ctx.addPath(tile);ctx.fillPath()
        ctx.restoreGState()
        ctx.addPath(tile)
        ctx.clip()
        let gradient=CGGradient(colorsSpace:CGColorSpace(name:CGColorSpace.sRGB),colors:[color(0x3B3A34),color(0x1D1D19)] as CFArray,locations:[0,1])!
        ctx.drawLinearGradient(gradient,start:CGPoint(x:215,y:100),end:CGPoint(x:760,y:924),options:[.drawsBeforeStartLocation,.drawsAfterEndLocation])
        ctx.translateBy(x:86,y:83)
        ctx.scaleBy(x:13.3,y:13.3)
        func pt(_ x:CGFloat,_ y:CGFloat)->CGPoint { CGPoint(x:x,y:y) }
        ctx.setFillColor(color(0xFF7546))
        ctx.move(to:pt(11,16))
        ctx.addQuadCurve(to:pt(16,12),control:pt(11,11))
        ctx.addLine(to:pt(43,18))
        ctx.addQuadCurve(to:pt(48,24),control:pt(48,19))
        ctx.addLine(to:pt(48,46))
        ctx.addLine(to:pt(15,39))
        ctx.addQuadCurve(to:pt(11,34),control:pt(11,38))
        ctx.fillPath()
        ctx.setFillColor(color(0xFFFDF5))
        ctx.move(to:pt(11,29))
        ctx.addQuadCurve(to:pt(15,24),control:pt(11,25))
        ctx.addLine(to:pt(48,16))
        ctx.addQuadCurve(to:pt(53,20),control:pt(53,15))
        ctx.addLine(to:pt(53,44))
        ctx.addQuadCurve(to:pt(49,49),control:pt(53,48))
        ctx.addLine(to:pt(16,57))
        ctx.addQuadCurve(to:pt(11,53),control:pt(11,58))
        ctx.fillPath()
        ctx.setStrokeColor(color(0x292821));ctx.setLineCap(.round);ctx.setLineWidth(4)
        ctx.move(to:pt(21,34));ctx.addLine(to:pt(43,29))
        ctx.move(to:pt(21,43));ctx.addLine(to:pt(34,40));ctx.strokePath()
        let name = "icon_\(p)x\(p)" + (scale == 2 ? "@2x" : "") + ".png"
        let file = dir.appendingPathComponent(name)
        let image = CGImageDestinationCreateWithURL(file as CFURL,UTType.png.identifier as CFString,1,nil)!
        CGImageDestinationAddImage(image,ctx.makeImage()!,nil)
        precondition(CGImageDestinationFinalize(image))
    }
}
