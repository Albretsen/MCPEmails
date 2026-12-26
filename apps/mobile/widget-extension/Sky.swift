import SwiftUI
import WidgetKit

private func color(_ hex: UInt32) -> Color {
  Color(.sRGB, red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255)
}

/// The app's colors, by day and by night: src/attention/theme.ts, and the sky of src/ui/CloudSky.tsx.
struct Air {
  let ink, body, amber, paper, line, mark, thread: Color
  let sky: [Color]
  /// Which of the pictures in src/ui.
  let bank, plane: String
  /// Text can lie over them.
  let clouds: Double

  static let day = Air(ink: color(0x0b2445), body: color(0x455670), amber: color(0x93490b), paper: .white,
    line: color(0xdbe5f2), mark: color(0x2547e5), thread: .white,
    sky: [0x80cbff, 0x95d6ff, 0xb6e3ff, 0xc2eaff, 0xb4e3ff, 0x85c6ff].map(color), bank: "bank-day", plane: "glider", clouds: 1)
  static let night = Air(ink: color(0xeff5ff), body: color(0xbecde3), amber: color(0xffce85), paper: color(0x14233b),
    line: color(0x2c405b), mark: color(0x8eaaff), thread: color(0xb4ccff),
    sky: [0x13284e, 0x213b65, 0x192e51, 0x111d33, 0x162a4b, 0x26436f].map(color), bank: "bank-night", plane: "glider-night", clouds: 0.6)
}

/// The sky of the app's first page, with one bank of clouds in the corner.
struct Sky: View {
  let air: Air

  var body: some View {
    GeometryReader { space in
      let wide = min(space.size.width, space.size.height * 1.5)
      LinearGradient(stops: zip(air.sky, [0, 0.21, 0.37, 0.62, 0.84, 1]).map { Gradient.Stop(color: $0, location: $1) },
                     startPoint: .top, endPoint: .bottom)
        .overlay(alignment: .bottomTrailing) {
          Image(uiImage: UIImage(named: air.bank) ?? UIImage()).resizable()
            .frame(width: wide * 1.3, height: wide * 1.3 * 0.469)
            .scaleEffect(x: -1)
            .offset(x: wide * 0.36, y: wide * 0.13)
            .opacity(air.clouds)
        }
        .clipped()
    }
    .accessibilityHidden(true)
  }
}

/// The envelope of assets/icon.svg. The gap around the dot is cut out, so it is right on any background.
private struct Envelope: Shape {
  static let box = CGRect(x: 176, y: 198, width: 686, height: 576)

  func path(in rect: CGRect) -> Path {
    let body = CGPath(roundedRect: CGRect(x: 207, y: 323, width: 610, height: 420), cornerWidth: 79, cornerHeight: 79, transform: nil)
    let flap = CGMutablePath()
    flap.move(to: CGPoint(x: 232, y: 351))
    flap.addLine(to: CGPoint(x: 484, y: 535))
    flap.addQuadCurve(to: CGPoint(x: 540, y: 535), control: CGPoint(x: 512, y: 555))
    flap.addLine(to: CGPoint(x: 775, y: 364))
    let line = { (path: CGPath) in path.copy(strokingWithWidth: 62, lineCap: .round, lineJoin: .round, miterLimit: 10) }
    let gap = CGPath(ellipseIn: CGRect(x: 628, y: 158, width: 274, height: 274), transform: nil)
    let scale = rect.width / Self.box.width
    return Path(line(body).union(line(flap)).subtracting(gap))
      .applying(CGAffineTransform(translationX: -Self.box.minX, y: -Self.box.minY))
      .applying(CGAffineTransform(scaleX: scale, y: scale))
      .offsetBy(dx: rect.minX, dy: rect.minY)
  }
}

/// The logo mark alone, as in src/ui/Brand.tsx.
struct Mark: View {
  let width: CGFloat
  let line: Color
  var dot = color(0x1fcb8b)

  var body: some View {
    let scale = width / Envelope.box.width
    Envelope().fill(line)
      .overlay(alignment: .topTrailing) { Circle().fill(dot).frame(width: 194 * scale).widgetAccentable() }
      .frame(width: width, height: Envelope.box.height * scale)
      .accessibilityHidden(true)
  }
}

/// The paper plane and its thread, resting the way they do in the app's sky (src/ui/Flight.tsx).
struct Plane: View {
  let air: Air
  let width: CGFloat

  var body: some View {
    // In the units of the original drawing: from the end of the thread to the tip of the plane.
    let scale = width / 514
    ZStack(alignment: .topLeading) {
      Path { path in
        path.move(to: CGPoint(x: 0, y: 153))
        path.addCurve(to: CGPoint(x: 199, y: 68), control1: CGPoint(x: 128, y: 143), control2: CGPoint(x: 237, y: 74))
        path.addCurve(to: CGPoint(x: 227, y: 140), control1: CGPoint(x: 153, y: 60), control2: CGPoint(x: 106, y: 167))
        path.addCurve(to: CGPoint(x: 314, y: 115), control1: CGPoint(x: 257, y: 133), control2: CGPoint(x: 287, y: 126))
      }
      .applying(CGAffineTransform(scaleX: scale, y: scale))
      .stroke(air.thread, style: StrokeStyle(lineWidth: max(1, 4.2 * scale), lineCap: .round))
      .mask(LinearGradient(colors: [.clear, .black], startPoint: .leading, endPoint: UnitPoint(x: 0.35, y: 0.5)))
      picture.frame(width: 247 * scale, height: 128 * scale).offset(x: 267 * scale)
    }
    .frame(width: width, height: 170 * scale, alignment: .topLeading)
    .accessibilityHidden(true)
  }

  @ViewBuilder private var picture: some View {
    let image = Image(uiImage: UIImage(named: air.plane) ?? UIImage()).resizable()
    // Where the phone colors its widgets itself, a picture would become one flat shape.
    if #available(iOS 18.0, *) { image.widgetAccentedRenderingMode(.accentedDesaturated) } else { image }
  }
}
