// Colours the app icon from its one-colour shape (icon-mono.png). Run: swift scripts/art/icon.swift
import AppKit
let dir = "apps/mobile/assets/"
let mono = NSBitmapImageRep(data: try! Data(contentsOf: URL(fileURLWithPath: dir + "icon-mono.png")))!.cgImage!
let n = mono.width, box = CGRect(x: 0, y: 0, width: n, height: n), rgb = CGColorSpace(name: CGColorSpace.sRGB)!
func color(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) -> CGColor { CGColor(colorSpace: rgb, components: [r / 255, g / 255, b / 255, 1])! }
func save(_ name: String, opaque: Bool, _ draw: (CGContext) -> Void) {
  let info = opaque ? CGImageAlphaInfo.noneSkipLast : CGImageAlphaInfo.premultipliedLast
  let c = CGContext(data: nil, width: n, height: n, bitsPerComponent: 8, bytesPerRow: 0, space: rgb, bitmapInfo: info.rawValue)!
  draw(c); try! NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: dir + name))
}
let sky = { (c: CGContext) in
  let g = CGGradient(colorsSpace: rgb, colors: [color(255, 196, 84), color(255, 112, 104), color(150, 76, 236)] as CFArray, locations: [0, 0.5, 1])!
  c.drawLinearGradient(g, start: CGPoint(x: 0, y: n), end: CGPoint(x: n, y: 0), options: [])
}
let mark = { (c: CGContext) in c.beginTransparencyLayer(auxiliaryInfo: nil); c.draw(mono, in: box); c.setBlendMode(.sourceIn); c.setFillColor(color(255, 255, 255)); c.fill(box); c.endTransparencyLayer() }
save("icon-background.png", opaque: true, sky); save("icon-foreground.png", opaque: false, mark); save("icon.png", opaque: true) { sky($0); mark($0) }
