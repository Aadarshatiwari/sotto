// Lists every recorded frame with how much it differs from the last, and draws the changing ones on one sheet.
import AVFoundation; import AppKit
let a = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1])); let tr = a.tracks(withMediaType: .video)[0]
let r = try! AVAssetReader(asset: a); let o = AVAssetReaderTrackOutput(track: tr, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]); r.add(o); r.startReading()
var last: [UInt8] = [], shots: [(Double, CGImage)] = []; let ctx = CIContext()
while let s = o.copyNextSampleBuffer() { guard let b = CMSampleBufferGetImageBuffer(s) else { continue }; let t = CMSampleBufferGetPresentationTimeStamp(s).seconds
  CVPixelBufferLockBaseAddress(b, .readOnly); let p = CVPixelBufferGetBaseAddress(b)!.assumingMemoryBound(to: UInt8.self), w = CVPixelBufferGetWidth(b), h = CVPixelBufferGetHeight(b), row = CVPixelBufferGetBytesPerRow(b); var v: [UInt8] = []; for y in stride(from: 60, to: h, by: 12) { for x in stride(from: 0, to: w, by: 12) { v.append(p[y * row + x * 4 + 1]) } }; CVPixelBufferUnlockBaseAddress(b, .readOnly)
  let diff = last.isEmpty ? 0 : zip(v, last).reduce(0.0) { $0 + abs(Double($1.0) - Double($1.1)) } / Double(v.count); last = v
  if diff > 0.15 { let i = CIImage(cvPixelBuffer: b); shots.append((t, ctx.createCGImage(i, from: i.extent)!)); print(String(format: "%.3f:%.1f", t, diff), terminator: "  ") } }
print("\nchanged frames", shots.count)
let pick = Array(shots.suffix(40)), cw = 150, ch = 334, cols = 10, rows = (pick.count + 9) / 10; let c = CGContext(data: nil, width: cw * cols, height: (ch + 16) * rows, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
NSGraphicsContext.current = NSGraphicsContext(cgContext: c, flipped: false)
for (i, x) in pick.enumerated() { let px = (i % cols) * cw, py = (rows - 1 - i / cols) * (ch + 16); c.draw(x.1, in: CGRect(x: px, y: py, width: cw - 4, height: ch)); (String(format: "%.0f ms", (x.0 - pick[0].0) * 1000) as NSString).draw(at: NSPoint(x: px + 4, y: py + ch), withAttributes: [.foregroundColor: NSColor.white, .font: NSFont.systemFont(ofSize: 12)]) }
try! NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
