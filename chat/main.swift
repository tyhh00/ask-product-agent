// The window around the product agent chat. The page (index.html, chat.js) draws; feed.mjs knows everything else.
//
// open.mjs builds it and opens it with context.json: {"session","socket","cwd"} of the Claude chat it belongs to.
// Opening it again switches the same window to that chat.
// Closing the window ends the app and the helper with it.
import Cocoa
import WebKit

// Written into Info.plist by open.mjs.
let folder = URL(fileURLWithPath: Bundle.main.object(forInfoDictionaryKey: "ChatFolder") as? String ?? ".")
let node = Bundle.main.object(forInfoDictionaryKey: "NodePath") as? String ?? "/usr/local/bin/node"

final class App: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
  var window: NSWindow!
  var web: WKWebView!
  let feed = Process()
  let input = Pipe(), output = Pipe()
  var pending = Data(), queue: [String] = [], isReady = false
  var context = "{}"

  func applicationDidFinishLaunching(_: Notification) {
    let config = WKWebViewConfiguration()
    config.userContentController.add(self, name: "app")
    web = WKWebView(frame: .zero, configuration: config)
    web.navigationDelegate = self
    web.underPageBackgroundColor = .windowBackgroundColor
    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 980, height: 780), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = "Product agent"
    window.minSize = NSSize(width: 460, height: 420)
    window.contentView = web
    window.isReleasedWhenClosed = false
    // First time: on the right of the screen, beside the terminal. After that, wherever it was left.
    if let area = NSScreen.main?.visibleFrame { window.setFrameTopLeftPoint(NSPoint(x: area.maxX - 1000, y: area.maxY - 20)) }
    window.setFrameAutosaveName("chat")
    menu()
    startFeed()
    web.loadFileURL(folder.appendingPathComponent("index.html"), allowingReadAccessTo: folder)
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    if CommandLine.arguments.contains("--shot") { shoot() }
  }

  func applicationShouldTerminateAfterLastWindowClosed(_: NSApplication) -> Bool { true }
  func applicationWillTerminate(_: Notification) { try? input.fileHandleForWriting.close() }

  // `open -a … context.json`, at launch and while running.
  func application(_: NSApplication, openFiles names: [String]) {
    if let name = names.first, let text = try? String(contentsOfFile: name, encoding: .utf8) {
      context = text.replacingOccurrences(of: "\n", with: " ")
      if isReady { send("{\"type\":\"open\",\"context\":\(context)}") }
    }
    window?.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    NSApp.reply(toOpenOrPrint: .success)
  }

  // ---- helper process

  func startFeed() {
    feed.executableURL = URL(fileURLWithPath: node)
    feed.arguments = [folder.appendingPathComponent("feed.mjs").path]
    var env = ProcessInfo.processInfo.environment
    // An app opened from Finder does not get the shell's PATH.
    env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:\(NSHomeDirectory())/.local/bin:/usr/bin:/bin"
    feed.environment = env
    feed.standardInput = input
    feed.standardOutput = output
    output.fileHandleForReading.readabilityHandler = { [weak self] handle in
      let data = handle.availableData
      if data.isEmpty { handle.readabilityHandler = nil; return }
      DispatchQueue.main.async { self?.take(data) }
    }
    do { try feed.run() } catch { NSAlert(error: error).runModal() }
  }
  func send(_ line: String) { try? input.fileHandleForWriting.write(contentsOf: Data((line + "\n").utf8)) }
  func take(_ data: Data) {
    pending.append(data)
    while let end = pending.firstIndex(of: 10) {
      let line = String(decoding: pending[pending.startIndex..<end], as: UTF8.self)
      pending.removeSubrange(pending.startIndex...end)
      web.callAsyncJavaScript("receive(JSON.parse(line))", arguments: ["line": line], in: nil, in: .page)
    }
  }

  // ---- page

  func userContentController(_: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let line = message.body as? String, let body = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any] else { return }
    switch body["type"] as? String {
    case "ready":
      isReady = true
      send("{\"type\":\"open\",\"context\":\(context)}")
    case "link":
      guard let url = URL(string: body["href"] as? String ?? "") else { return }
      if url.scheme == "https" || url.scheme == "http" { NSWorkspace.shared.open(url) }
      // A file is shown in Finder, never opened: the text came from an agent.
      if url.isFileURL { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: url.path)]) }
    default: send(line)
    }
  }
  func webView(_: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    decisionHandler(action.request.url?.isFileURL == true && action.navigationType == .other ? .allow : .cancel)
  }

  // Without these, Cmd-C, Cmd-V, Cmd-W and Cmd-Q do nothing.
  func menu() {
    let bar = NSMenu()
    func add(_ title: String, _ items: [(String, Selector, String)]) {
      let holder = NSMenuItem(), sub = NSMenu(title: title)
      for (name, action, key) in items { sub.addItem(withTitle: name, action: action, keyEquivalent: key) }
      holder.submenu = sub
      bar.addItem(holder)
    }
    add("Product Agent", [("Hide", #selector(NSApplication.hide(_:)), "h"), ("Quit", #selector(NSApplication.terminate(_:)), "q")])
    add("Edit", [("Undo", Selector(("undo:")), "z"), ("Redo", Selector(("redo:")), "Z"), ("Cut", #selector(NSText.cut(_:)), "x"), ("Copy", #selector(NSText.copy(_:)), "c"), ("Paste", #selector(NSText.paste(_:)), "v"), ("Select All", #selector(NSText.selectAll(_:)), "a")])
    add("Window", [("Close", #selector(NSWindow.performClose(_:)), "w"), ("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m")])
    NSApp.mainMenu = bar
  }

  // For checks: --shot out.png [--eval js] [--after seconds] [--context file], then quits.
  func shoot() {
    let args = CommandLine.arguments
    func value(_ name: String) -> String? { args.firstIndex(of: name).flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil } }
    if let file = value("--context"), let text = try? String(contentsOfFile: file, encoding: .utf8) { context = text.replacingOccurrences(of: "\n", with: " ") }
    if let js = value("--eval") { DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.web.evaluateJavaScript(js) { r, e in if let e { print("eval error:", e) } else if let r { print(r) } } } }
    DispatchQueue.main.asyncAfter(deadline: .now() + (Double(value("--after") ?? "4") ?? 4)) {
      self.web.takeSnapshot(with: nil) { image, _ in
        if let tiff = image?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) { try? png.write(to: URL(fileURLWithPath: value("--shot")!)) }
        NSApp.terminate(nil)
      }
    }
  }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
