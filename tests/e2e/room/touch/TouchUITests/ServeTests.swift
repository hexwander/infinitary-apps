import XCTest

/// Throwaway lab: real finger drags on order. io/drag.in = "id x y1 y2 [velocity]" or "id tap x y", in screen points.
final class ServeTests: XCTestCase {
    func testServe() throws {
        let env = ProcessInfo.processInfo.environment
        let io = env["LAB_IO"]!, bundle = env["LAB_APP"] ?? "lab.room.host"
        let app = XCUIApplication(bundleIdentifier: bundle)
        if bundle == "lab.room.host" { app.launchEnvironment = ["LAB_IO": io]; app.launch() } else { app.activate() }
        let o = app.coordinate(withNormalizedOffset: .zero)
        func at(_ x: Double, _ y: Double) -> XCUICoordinate { o.withOffset(CGVector(dx: x, dy: y)) }
        try? "up".write(toFile: io + "/serve", atomically: true, encoding: .utf8)
        var done = "", end = Date().addingTimeInterval(3300)
        while Date() < end {
            if FileManager.default.fileExists(atPath: io + "/stop-serve") { break }
            guard let s = try? String(contentsOfFile: io + "/drag.in", encoding: .utf8) else { usleep(100_000); continue }
            let p = s.split(whereSeparator: { " \n".contains($0) }).map(String.init)
            if p.isEmpty || p[0] == done { usleep(100_000); continue }
            done = p[0]
            if p.count > 1, p[1] == "tap" { at(Double(p[2])!, Double(p[3])!).tap() }
            else if p.count > 5, p[1] == "way" {
                let n = p.dropFirst(2).map { Double($0)! }
                at(n[0], n[1]).press(forDuration: 0.03, thenDragTo: at(n[2], n[3]), withVelocity: XCUIGestureVelocity(CGFloat(n.count > 4 ? n[4] : 500)), thenHoldForDuration: 0.02)
            }
            else if p.count > 2, p[1] == "type" { app.typeText(p.dropFirst(2).joined(separator: " ").replacingOccurrences(of: "\\n", with: "\n")) }
            else if p.count > 2, p[1] == "turn" { XCUIDevice.shared.orientation = p[2] == "side" ? .landscapeLeft : .portrait; usleep(1_500_000) }
            else if p.count > 1, p[1] == "see" {
                // io/labels.txt: one "kind|start of the label" per line; the answer holds the first match's frame per line.
                let kinds: [String: XCUIElement.ElementType] = ["button": .button, "text": .staticText, "field": .textView, "any": .any, "keyboard": .keyboard, "web": .webView, "other": .other]
                var out = ""
                for line in (try? String(contentsOfFile: io + "/labels.txt", encoding: .utf8))?.split(separator: "\n") ?? [] {
                    let cut = line.split(separator: "|", maxSplits: 1).map(String.init)
                    let q = app.descendants(matching: kinds[cut[0]] ?? .any)
                    let e = cut.count > 1 ? q.matching(NSPredicate(format: "label BEGINSWITH %@", cut[1])).firstMatch : q.firstMatch
                    if e.exists { let f = e.frame; out += "\(line)\t\(f.minX) \(f.minY) \(f.maxX) \(f.maxY)\t\(((e.value as? String) ?? "").prefix(200).replacingOccurrences(of: "\n", with: "/"))\n" } else { out += "\(line)\tnone\t\n" }
                }
                try? out.write(toFile: io + "/frames.txt", atomically: true, encoding: .utf8)
                if p.count > 2 { try? app.debugDescription.write(toFile: io + "/tree.txt", atomically: true, encoding: .utf8) }
            }
            else if p.count > 1, p[1] == "home" { XCUIDevice.shared.press(.home); usleep(500_000); app.activate() }
            else if p.count > 3 {
                let x = Double(p[1])!, a = Double(p[2])!, b = Double(p[3])!, v = p.count > 4 ? Double(p[4])! : 500
                at(x, a).press(forDuration: 0.03, thenDragTo: at(x, b), withVelocity: XCUIGestureVelocity(CGFloat(v)), thenHoldForDuration: 0.1)
            }
            usleep(900_000)
            try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: io + "/shot.png"))
            try? done.write(toFile: io + "/drag.out", atomically: true, encoding: .utf8)
        }
        _ = end; end = Date()
        try? "down".write(toFile: io + "/serve", atomically: true, encoding: .utf8)
    }
}
