// Draws the other versions of assets/icon.svg. In apps/mobile: swift scripts/icons.swift
import AppKit

let icon = try String(contentsOfFile: "assets/icon.svg", encoding: .utf8)

/// `paper` goes from the top of the envelope to the bottom, `dot` across the dot.
func draw(_ name: String, paper: (String, String), dot: (String, String), ground: String = "none", size: Double = 1) throws {
  // Around the same middle.
  let side = 1024 / size, edge = (1024 - side) / 2
  var svg = icon
  for (old, new) in [
    ("viewBox=\"0 0 1024 1024\"", "viewBox=\"\(edge) \(edge) \(side) \(side)\""), ("fill=\"url(#sky)\"", "fill=\"\(ground)\""),
    ("stop-color=\"#FFF\"", "stop-color=\"\(paper.0)\""), ("stop-color=\"#D5E5FF\"", "stop-color=\"\(paper.1)\""),
    ("stroke=\"#FFF\"", "stroke=\"\(paper.0)\""),
    ("stop-color=\"#5DF6C4\"", "stop-color=\"\(dot.0)\""), ("stop-color=\"#1FCB8B\"", "stop-color=\"\(dot.1)\""),
  ] {
    guard svg.contains(old) else { fatalError("assets/icon.svg has changed: \(old)") }
    svg = svg.replacingOccurrences(of: old, with: new)
  }
  let context = CGContext(data: nil, width: 1024, height: 1024, bitsPerComponent: 8, bytesPerRow: 0,
    space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
  NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
  NSImage(data: Data(svg.utf8))!.draw(in: NSRect(x: 0, y: 0, width: 1024, height: 1024))
  let png = NSBitmapImageRep(cgImage: context.makeImage()!).representation(using: .png, properties: [:])!
  try png.write(to: URL(fileURLWithPath: "assets/\(name).png"))
}

// iPhone puts its own dark ground behind this one.
try draw("icon-dark", paper: ("#A9C3FF", "#4D78FF"), dot: ("#5DF6C4", "#1FCB8B"))
// Grey, and the system gives it the color that was chosen.
try draw("icon-tinted", paper: ("#E8E8E8", "#A0A0A0"), dot: ("#FFF", "#FFF"), ground: "#000")
// Android's themed icon: only its shape is used, as large as in adaptive-foreground.png.
try draw("adaptive-monochrome", paper: ("#FFF", "#FFF"), dot: ("#FFF", "#FFF"), size: 0.71)
