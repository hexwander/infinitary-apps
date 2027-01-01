import UIKit
import WebKit

/// Throwaway lab: one web view at an exact page size, as an iPhone browser holds it. LAB_IO holds its orders and answers.
let io = ProcessInfo.processInfo.environment["LAB_IO"] ?? NSTemporaryDirectory()
func read(_ n: String) -> String? { try? String(contentsOfFile: io + "/" + n, encoding: .utf8) }
func write(_ n: String, _ s: String) { try? s.write(toFile: io + "/" + n, atomically: true, encoding: .utf8) }

final class Page: UIViewController, WKNavigationDelegate, WKUIDelegate {
    let web = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
    var size = CGSize(width: 402, height: 690), at = "", done = ""
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .darkGray
        web.isInspectable = true; web.scrollView.contentInsetAdjustmentBehavior = .never
        web.navigationDelegate = self; web.uiDelegate = self
        view.addSubview(web)
        Timer.scheduledTimer(withTimeInterval: 0.15, repeats: true) { [weak self] _ in self?.tick() }
    }
    override func viewDidLayoutSubviews() { place() }
    func place() {
        web.frame = CGRect(x: (view.bounds.width - size.width) / 2, y: 66, width: size.width, height: size.height)
        write("placed", "\(web.frame.minX) \(web.frame.minY) \(web.frame.width) \(web.frame.height)")
    }
    func tick() {
        if let s = read("size")?.split(whereSeparator: { " \n".contains($0) }).compactMap({ Double($0) }), s.count == 2, size != CGSize(width: s[0], height: s[1]) {
            size = CGSize(width: s[0], height: s[1]); place()
        }
        if let u = read("url")?.trimmingCharacters(in: .whitespacesAndNewlines), u != at, let to = URL(string: u) { at = u; web.load(URLRequest(url: to)) }
        if let j = read("js.in"), let cut = j.firstIndex(of: "\n") {
            let id = String(j[..<cut]); if id == done { return }
            done = id
            web.evaluateJavaScript(String(j[j.index(after: cut)...])) { v, e in write("js.out", id + "\n" + (v.map { "\($0)" } ?? "ERR \(String(describing: e))")) }
        }
    }
    /// A page may keep its key: this unsigned lab app has no keychain of its own to hold the wrapping key.
    @objc(_webCryptoMasterKeyForWebView:) func masterKey(_ w: WKWebView) -> Data { Data(repeating: 7, count: 16) }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { write("nav", "fail \(e)") }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { write("nav", "ok \(w.url?.path ?? "")") }
}

final class Scene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ s: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let s = s as? UIWindowScene else { return }
        window = UIWindow(windowScene: s); window?.rootViewController = Page(); window?.makeKeyAndVisible()
    }
}
final class App: UIResponder, UIApplicationDelegate {
    func application(_ a: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool { a.isIdleTimerDisabled = true; return true }
    func application(_ a: UIApplication, configurationForConnecting c: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let k = UISceneConfiguration(name: nil, sessionRole: c.role); k.delegateClass = Scene.self; return k
    }
}
UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(App.self))
