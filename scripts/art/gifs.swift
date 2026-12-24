// Draws the app's own animated GIFs: "Dot", the dot of the logo between its two arcs. All original artwork, no licences needed.
// Run: swiftc -O scripts/art/gifs.swift -o /tmp/gifs && /tmp/gifs <Figtree bold ttf> apps/mobile/assets/gifs
import AppKit
import ImageIO
import UniformTypeIdentifiers
let A = CommandLine.arguments
CTFontManagerRegisterFontsForURL(URL(fileURLWithPath: A[1]) as CFURL, .process, nil)
let family = (CTFontManagerCreateFontDescriptorsFromURL(URL(fileURLWithPath: A[1]) as CFURL) as! [CTFontDescriptor])[0]
let W = 240, N = 18
func rgb(_ h: Int, _ a: CGFloat = 1) -> NSColor { NSColor(deviceRed: CGFloat(h >> 16 & 255) / 255, green: CGFloat(h >> 8 & 255) / 255, blue: CGFloat(h & 255) / 255, alpha: a) }
let cream = rgb(0xF6F1E7), ink = rgb(0x23160A), amber = rgb(0xF2B880), teal = rgb(0x7FD1C1), red = rgb(0xE8574F), blue = rgb(0x6FB7F2), gold = rgb(0xFFD166)
enum Eye { case open, happy, closed, heart, wide, wink, sad, cool }
enum Mouth { case smile, grin, flat, frown, oh, tongue, kiss }
enum Move { case bob, shake, nod, jump, sway, pulse, spin, slide, still }
enum Extra { case none, hearts, confetti, tears, zzz, stars, sun, moon, dots, steam, cake, wave, thumb, rain, bolt }
struct G { let id: String, text: String, bg: Int, eye: Eye, mouth: Mouth, move: Move, extra: Extra }
let all: [G] = [
  G(id: "hi", text: "Hi!", bg: 0x1F4E4A, eye: .open, mouth: .smile, move: .sway, extra: .wave), G(id: "love", text: "Love it", bg: 0x7A2E45, eye: .heart, mouth: .grin, move: .pulse, extra: .hearts),
  G(id: "haha", text: "Hahaha", bg: 0x7A4A12, eye: .happy, mouth: .grin, move: .shake, extra: .none), G(id: "wow", text: "Wow", bg: 0x3E3A7A, eye: .wide, mouth: .oh, move: .pulse, extra: .stars),
  G(id: "yes", text: "Yes!", bg: 0x245C3A, eye: .happy, mouth: .smile, move: .nod, extra: .none), G(id: "no", text: "Nope", bg: 0x6B2A2A, eye: .closed, mouth: .flat, move: .shake, extra: .none),
  G(id: "ok", text: "Okay", bg: 0x2B4A6B, eye: .wink, mouth: .smile, move: .nod, extra: .thumb), G(id: "thanks", text: "Thank you", bg: 0x5A3A6B, eye: .happy, mouth: .smile, move: .nod, extra: .hearts),
  G(id: "please", text: "Pleeease", bg: 0x6B4A2A, eye: .sad, mouth: .smile, move: .sway, extra: .none), G(id: "sorry", text: "Sorry", bg: 0x34465E, eye: .sad, mouth: .frown, move: .nod, extra: .none),
  G(id: "sad", text: "So sad", bg: 0x28405E, eye: .sad, mouth: .frown, move: .sway, extra: .tears), G(id: "angry", text: "Grrr", bg: 0x7A2020, eye: .closed, mouth: .frown, move: .shake, extra: .steam),
  G(id: "party", text: "Party time", bg: 0x4A2A6B, eye: .happy, mouth: .grin, move: .jump, extra: .confetti), G(id: "congrats", text: "Congrats!", bg: 0x1F5A5A, eye: .heart, mouth: .grin, move: .jump, extra: .confetti),
  G(id: "birthday", text: "Happy birthday", bg: 0x7A2E5A, eye: .happy, mouth: .grin, move: .bob, extra: .cake), G(id: "morning", text: "Good morning", bg: 0x2F6B8A, eye: .open, mouth: .smile, move: .bob, extra: .sun),
  G(id: "night", text: "Good night", bg: 0x1B2348, eye: .closed, mouth: .smile, move: .still, extra: .moon), G(id: "sleepy", text: "Sleepy", bg: 0x2E2A50, eye: .closed, mouth: .oh, move: .sway, extra: .zzz),
  G(id: "missyou", text: "Miss you", bg: 0x5E2E4A, eye: .sad, mouth: .smile, move: .sway, extra: .hearts), G(id: "kiss", text: "Mwah", bg: 0x8A3A55, eye: .wink, mouth: .kiss, move: .pulse, extra: .hearts),
  G(id: "cool", text: "Cool", bg: 0x20505E, eye: .cool, mouth: .smile, move: .nod, extra: .stars), G(id: "silly", text: "Silly", bg: 0x5E6B20, eye: .wink, mouth: .tongue, move: .spin, extra: .none),
  G(id: "hmm", text: "Hmm", bg: 0x44403A, eye: .open, mouth: .flat, move: .still, extra: .dots), G(id: "onmyway", text: "On my way", bg: 0x2A5E4A, eye: .open, mouth: .grin, move: .slide, extra: .none),
  G(id: "letsgo", text: "Let’s go!", bg: 0x8A4A12, eye: .wide, mouth: .grin, move: .jump, extra: .bolt), G(id: "rainy", text: "Stay in", bg: 0x33475A, eye: .closed, mouth: .smile, move: .bob, extra: .rain),
  G(id: "omg", text: "OMG", bg: 0x5A1F6B, eye: .wide, mouth: .oh, move: .shake, extra: .bolt), G(id: "bye", text: "Bye!", bg: 0x3A4A2A, eye: .happy, mouth: .smile, move: .sway, extra: .wave),
]
func oval(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ c: NSColor) { c.setFill(); NSBezierPath(ovalIn: NSRect(x: x - w / 2, y: y - h / 2, width: w, height: h)).fill() }
func line(_ c: NSColor, _ w: CGFloat, _ f: (NSBezierPath) -> Void) { let p = NSBezierPath(); p.lineWidth = w; p.lineCapStyle = .round; p.lineJoinStyle = .round; f(p); c.setStroke(); p.stroke() }
func arc(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat, _ a: CGFloat, _ b: CGFloat, _ c: NSColor, _ w: CGFloat) { line(c, w) { $0.appendArc(withCenter: NSPoint(x: x, y: y), radius: r, startAngle: a, endAngle: b) } }
func heart(_ x: CGFloat, _ y: CGFloat, _ s: CGFloat, _ c: NSColor) { let p = NSBezierPath(); p.move(to: NSPoint(x: x, y: y - s)); p.curve(to: NSPoint(x: x, y: y + s * 0.45), controlPoint1: NSPoint(x: x - s * 1.9, y: y + s * 0.2), controlPoint2: NSPoint(x: x - s * 0.75, y: y + s * 1.5)); p.curve(to: NSPoint(x: x, y: y - s), controlPoint1: NSPoint(x: x + s * 0.75, y: y + s * 1.5), controlPoint2: NSPoint(x: x + s * 1.9, y: y + s * 0.2)); c.setFill(); p.fill() }
func star(_ x: CGFloat, _ y: CGFloat, _ s: CGFloat, _ c: NSColor) { let p = NSBezierPath(); for i in 0..<8 { let r = i % 2 == 0 ? s : s * 0.32, a = CGFloat(i) * .pi / 4 + .pi / 2; let q = NSPoint(x: x + cos(a) * r, y: y + sin(a) * r); i == 0 ? p.move(to: q) : p.line(to: q) }; p.close(); c.setFill(); p.fill() }
func label(_ s: String, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat, _ c: NSColor) { let f = CTFontCreateWithFontDescriptor(family, size, nil) as NSFont; let t = NSAttributedString(string: s, attributes: [.font: f, .foregroundColor: c]); let b = t.size(); t.draw(at: NSPoint(x: x - b.width / 2, y: y - b.height / 2)) }
func frame(_ g: G, _ k: Int) {
  let t = CGFloat(k) / CGFloat(N), w = t * 2 * .pi; rgb(g.bg).setFill(); NSRect(x: 0, y: 0, width: W, height: W).fill()
  oval(120, 138, 190, 190, rgb(0xFFFFFF, 0.06))
  func each(_ n: Int, _ f: (Int, CGFloat, CGFloat) -> Void) { for i in 0..<n { let r = CGFloat((i * 73 + 29) % 100) / 100; f(i, r, (t + CGFloat(i) / CGFloat(n)).truncatingRemainder(dividingBy: 1)) } }
  switch g.extra {
  case .confetti: each(16) { i, r, u in [amber, teal, gold, red, blue][i % 5].setFill(); let x = r * 230 + sin(w + CGFloat(i)) * 6; NSBezierPath(roundedRect: NSRect(x: x, y: 240 - u * 260, width: 8, height: 5 + 5 * abs(cos(w * 2 + CGFloat(i)))), xRadius: 2, yRadius: 2).fill() }
  case .rain: each(14) { _, r, u in line(rgb(0x6FB7F2, 0.8), 3) { $0.move(to: NSPoint(x: r * 236, y: 240 - u * 250)); $0.line(to: NSPoint(x: r * 236 - 3, y: 228 - u * 250)) } }
  case .sun: for i in 0..<10 { let a = CGFloat(i) * .pi / 5 + w / 10; line(gold, 6) { $0.move(to: NSPoint(x: 200 + cos(a) * 26, y: 204 + sin(a) * 26)); $0.line(to: NSPoint(x: 200 + cos(a) * 34, y: 204 + sin(a) * 34)) } }; oval(200, 204, 40, 40, gold)
  case .moon: oval(196, 200, 44, 44, gold); oval(208, 208, 38, 38, rgb(g.bg)); each(7) { i, r, _ in star(14 + r * 150, 180 + CGFloat(i * 17 % 48), 4 + 3 * abs(sin(w / 2 + CGFloat(i))), cream) }
  case .stars: each(6) { i, _, _ in let a = CGFloat(i) * .pi / 3 + 0.4; star(120 + cos(a) * 104, 140 + sin(a) * 84, 6 + 6 * abs(sin(w / 2 + CGFloat(i))), gold) }
  case .bolt: for (i, x) in [CGFloat(28), 206].enumerated() where (k / 3 + i) % 2 == 0 { let p = NSBezierPath(); p.move(to: NSPoint(x: x + 8, y: 226)); for (a, b) in [(-8, 190), (4, 190), (-4, 160), (18, 200), (5, 200), (16, 226)] as [(CGFloat, CGFloat)] { p.line(to: NSPoint(x: x + a, y: b)) }; p.close(); gold.setFill(); p.fill() }
  default: break }
  NSGraphicsContext.saveGraphicsState(); let m = NSAffineTransform(); var dx: CGFloat = 0, dy: CGFloat = 0, rot: CGFloat = 0, sc: CGFloat = 1, sy: CGFloat = 1
  switch g.move { case .bob: dy = sin(w) * 6; case .shake: dx = sin(w * 3) * 7; case .nod: dy = -abs(sin(w)) * 9; case .jump: dy = abs(sin(w)) * 22; sy = 1 - 0.1 * max(0, 1 - abs(sin(w)) * 4); case .sway: rot = sin(w) * 9; case .pulse: sc = 1 + 0.07 * sin(w); case .spin: rot = 360 * t; case .slide: dx = (t * 2 - 1) * 190; dy = abs(sin(w * 3)) * 10; case .still: sc = 1 + 0.015 * sin(w) }
  m.translateX(by: 120 + dx, yBy: 136 + dy - 8); m.rotate(byDegrees: rot); m.scaleX(by: sc, yBy: sc * sy); m.concat()
  arc(0, 0, 76, 118, 242, amber, 15); arc(0, 0, 70, -52, 52, teal, 15); oval(0, 0, 104, 104, cream); oval(-32, -14, 16, 10, rgb(0xF08A7A, 0.45)); oval(32, -14, 16, 10, rgb(0xF08A7A, 0.45))
  let blink = k == 12 && (g.eye == .open || g.eye == .wide)
  for s in [CGFloat(-1), 1] { let x = 19 * s, y: CGFloat = 8
    if blink { line(ink, 4) { $0.move(to: NSPoint(x: x - 7, y: y)); $0.line(to: NSPoint(x: x + 7, y: y)) }; continue }
    switch g.eye { case .open: oval(x, y, 12, 16, ink); oval(x + 2, y + 4, 4, 4, cream)
    case .wide: oval(x, y + 2, 20, 24, ink); oval(x + 3, y + 7, 7, 7, cream)
    case .happy: arc(x, y - 4, 8, 20, 160, ink, 4.5); case .closed: arc(x, y + 4, 8, 200, 340, ink, 4.5)
    case .heart: heart(x, y + 1, 9 + sin(w * 2), red); case .wink: if s < 0 { oval(x, y, 12, 16, ink); oval(x + 2, y + 4, 4, 4, cream) } else { arc(x, y - 4, 8, 20, 160, ink, 4.5) }
    case .sad: oval(x, y, 14, 16, ink); oval(x - 2, y + 4, 6, 6, cream); oval(x + 3, y - 3, 3, 3, cream); line(ink, 3.5) { $0.move(to: NSPoint(x: x - 8 * s, y: y + 19)); $0.line(to: NSPoint(x: x + 8 * s, y: y + 13)) }
    case .cool: ink.setFill(); NSBezierPath(roundedRect: NSRect(x: x - 16, y: y - 8, width: 32, height: 19), xRadius: 8, yRadius: 8).fill(); line(rgb(0xFFFFFF, 0.5), 3) { $0.move(to: NSPoint(x: x - 7, y: y)); $0.line(to: NSPoint(x: x, y: y + 6)) }; if s > 0 { line(ink, 4) { $0.move(to: NSPoint(x: -8, y: y + 5)); $0.line(to: NSPoint(x: 8, y: y + 5)) } } } }
  if g.id == "angry" { for s in [CGFloat(-1), 1] { line(ink, 5) { $0.move(to: NSPoint(x: 28 * s, y: 26)); $0.line(to: NSPoint(x: 9 * s, y: 17)) } } }
  switch g.mouth { case .smile: arc(0, -12, 13, 200, 340, ink, 4.5)
  case .grin: let p = NSBezierPath(); p.appendArc(withCenter: NSPoint(x: 0, y: -13), radius: 17, startAngle: 180, endAngle: 360); p.close(); ink.setFill(); p.fill(); oval(0, -25, 14, 7, red)
  case .flat: line(ink, 4.5) { $0.move(to: NSPoint(x: -10, y: -20)); $0.line(to: NSPoint(x: 10, y: -20)) }; case .frown: arc(0, -34, 13, 30, 150, ink, 4.5)
  case .oh: oval(0, -24, 14 + 2 * sin(w * 2), 18 + 3 * sin(w * 2), ink)
  case .tongue: arc(0, -12, 14, 200, 340, ink, 4.5); red.setFill(); NSBezierPath(roundedRect: NSRect(x: -2, y: -38, width: 13, height: 16), xRadius: 6, yRadius: 6).fill(); case .kiss: heart(0, -20, 6, red) }
  if g.extra == .tears { for s in [CGFloat(-1), 1] { let u = (t * 2 + (s > 0 ? 0.5 : 0)).truncatingRemainder(dividingBy: 1); oval(20 * s, -4 - u * 38, 8, 12, blue) } }
  if g.extra == .thumb { }
  NSGraphicsContext.restoreGraphicsState()
  switch g.extra {
  case .hearts: each(5) { i, r, u in let side: CGFloat = i % 2 == 0 ? 30 : 210; heart(side + sin(w + CGFloat(i)) * 8 + (r - 0.5) * 16, 70 + u * 150, 5 + 6 * sin(u * .pi), red) }
  case .zzz: for i in 0..<3 { let u = (t + CGFloat(i) / 3).truncatingRemainder(dividingBy: 1); label("Z", 176 + u * 34, 164 + u * 56, 14 + u * 16, cream.withAlphaComponent(sin(u * .pi))) }
  case .dots: for i in 0..<3 { oval(168 + CGFloat(i) * 20, 208 + max(0, sin(w * 1 - CGFloat(i) * 0.8)) * 10, 12, 12, amber) }
  case .steam: for s in [CGFloat(-1), 1] { let u = (t * 3).truncatingRemainder(dividingBy: 1); oval(120 + s * (62 + u * 26), 196 + u * 20, 12 + u * 14, 12 + u * 12, cream.withAlphaComponent(0.8 * (1 - u))) }
  case .cake: rgb(0xF5D0C0).setFill(); NSBezierPath(roundedRect: NSRect(x: 172, y: 62, width: 56, height: 28), xRadius: 6, yRadius: 6).fill(); red.setFill(); NSRect(x: 172, y: 76, width: 56, height: 5).fill(); for i in 0..<3 { let x = 184 + CGFloat(i) * 16; line(teal, 4) { $0.move(to: NSPoint(x: x, y: 92)); $0.line(to: NSPoint(x: x, y: 102)) }; oval(x + sin(w * 3 + CGFloat(i)), 110, 7, 11, gold) }
  case .wave: NSGraphicsContext.saveGraphicsState(); let h = NSAffineTransform(); h.translateX(by: 206, yBy: 150); h.rotate(byDegrees: sin(w * 2) * 24); h.concat(); for (i, a) in [CGFloat(-26), -9, 9, 26].enumerated() { let q = (90 - a) * .pi / 180; line(cream, 8.5) { $0.move(to: NSPoint(x: 0, y: 14)); $0.line(to: NSPoint(x: cos(q) * (i == 0 || i == 3 ? 32 : 37), y: 8 + sin(q) * (i == 0 || i == 3 ? 28 : 32))) } }; line(cream, 9) { $0.move(to: NSPoint(x: -4, y: 6)); $0.line(to: NSPoint(x: -24, y: 16)) }; oval(0, 8, 30, 30, cream); NSGraphicsContext.restoreGraphicsState()
  case .thumb: let y = 150 + abs(sin(w)) * 10; cream.setFill(); NSBezierPath(roundedRect: NSRect(x: 192, y: y - 18, width: 34, height: 30), xRadius: 9, yRadius: 9).fill(); line(cream, 12) { $0.move(to: NSPoint(x: 200, y: y + 6)); $0.line(to: NSPoint(x: 206, y: y + 26)) }; for i in 0..<2 { line(rgb(0x23160A, 0.25), 2) { $0.move(to: NSPoint(x: 212, y: y - 8 + CGFloat(i) * 10)); $0.line(to: NSPoint(x: 224, y: y - 8 + CGFloat(i) * 10)) } }
  default: break }
  label(g.text, 120, 28, g.text.count > 11 ? 27 : 32, cream)
}
try! FileManager.default.createDirectory(atPath: A[2], withIntermediateDirectories: true)
for g in all {
  let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: "\(A[2])/\(g.id).gif") as CFURL, UTType.gif.identifier as CFString, N, nil)!
  CGImageDestinationSetProperties(d, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFLoopCount: 0]] as CFDictionary)
  for k in 0..<N {
    let r = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: W, pixelsHigh: W, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: r); frame(g, k); NSGraphicsContext.current!.flushGraphics()
    CGImageDestinationAddImage(d, r.cgImage!, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFDelayTime: 0.07]] as CFDictionary)
  }
  CGImageDestinationFinalize(d)
}
