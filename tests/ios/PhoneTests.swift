// The phone app on a real iOS simulator: Safari, a finger's swipe, Add to Home
// Screen, and the icon, first with the server up and then with it gone. Runs on
// GitHub's Macs (.github/workflows/ios.yml). The sample student only.
import XCTest

final class PhoneTests: XCTestCase {
  let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
  let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  let app = XCUIApplication(bundleIdentifier: "com.apple.webapp")
  let address = URL(string: "http://localhost:8790/")!

  override func setUp() { continueAfterFailure = false }

  func shot(_ name: String) {
    let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    picture.name = name
    picture.lifetime = .keepAlways
    add(picture)
  }

  // Anything on screen whose label holds the text. A miss prints the screen's
  // own description, which names what is really there.
  @discardableResult
  func find(_ text: String, in place: XCUIApplication, wait: TimeInterval = 15) -> XCUIElement {
    let item = place.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch
    if !item.waitForExistence(timeout: wait) {
      shot("missing \(text)")
      print("SCREEN for \(text)\n\(place.debugDescription)\nEND SCREEN")
      XCTFail("\(text) is not on the screen")
    }
    return item
  }

  func says(_ text: String, in place: XCUIApplication) -> Bool {
    place.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch.exists
  }

  // Safari's "View Bookmarks" tip hangs off the ••• button, covers the page and
  // is invisible to the test tools: its cross is pressed by where it sits.
  func closeTip() {
    let more = safari.buttons["MoreMenuButton"]
    guard more.waitForExistence(timeout: 5) else { return }
    for _ in 0..<3 where !more.isHittable {
      more.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).withOffset(CGVector(dx: 21, dy: -195)).tap()
      sleep(1)
    }
  }

  // One of the app's own four tabs.
  func tab(_ name: String, in place: XCUIApplication) {
    let button = place.buttons.matching(NSPredicate(format: "label == %@", name)).firstMatch
    XCTAssertTrue(button.waitForExistence(timeout: 10), "no \(name) tab")
    button.tap()
  }

  // What Apple's menus call things, for when a new iOS renames them.
  func names(_ place: XCUIApplication, _ title: String) {
    sleep(1)
    shot(title)
    // One snapshot of the text, since a menu moving under a live query fails it.
    let labels = place.debugDescription.split(separator: "\n").filter { $0.contains("Button") || $0.contains("Cell") }.compactMap { line in line.range(of: "(identifier|label): .*", options: .regularExpression).map { String(line[$0]) } }
    print("NAMES \(title): \(labels)")
  }

  func press(_ names: [String], in place: XCUIApplication, wait: TimeInterval = 8) -> Bool {
    let end = Date().addingTimeInterval(wait)
    repeat {
      for name in names {
        for item in [place.buttons[name], place.cells[name], place.otherElements[name]] where item.exists && item.isEnabled && item.isHittable {
          item.tap()
          return true
        }
      }
      usleep(300_000)
    } while Date() < end
    return false
  }

  func test1SafariToHomeScreen() {
    // A newly booted simulator can time out on its first page.
    let sample = safari.buttons["Try it with a sample student"]
    for _ in 0..<4 where !sample.exists {
      XCUIDevice.shared.system.open(address)
      _ = safari.wait(for: .runningForeground, timeout: 30)
      _ = sample.waitForExistence(timeout: 25)
    }
    // On a new iPhone Safari's own tips take the first tap or two.
    for _ in 0..<4 where sample.exists {
      if sample.isHittable { sample.tap() }
      _ = sample.waitForNonExistence(timeout: 4)
    }
    find("B2-304", in: safari)
    closeTip()
    shot("1 today")

    // A scroll that begins on a class must not skip it.
    let first = find("Operating Systems B2-304", in: safari).coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5))
    first.press(forDuration: 0.02, thenDragTo: first.withOffset(CGVector(dx: 6, dy: -230)))
    sleep(1)
    shot("1b scrolled")
    XCTAssertFalse(says("Lecture Skipping", in: safari), "scrolling skipped a class")

    let lecture = find("Machine Learning B3-107", in: safari)
    XCTAssertTrue(lecture.isHittable, "the class is in reach")
    let start = lecture.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.5))
    start.press(forDuration: 0.02, thenDragTo: start.withOffset(CGVector(dx: 170, dy: 0)))
    find("You can skip this", in: safari)
    shot("2 skipped")

    tab("Attendance", in: safari)
    find("misses left", in: safari)
    sleep(1)
    shot("3 attendance")
    let title = safari.staticTexts.matching(NSPredicate(format: "label == 'Attendance'")).allElementsBoundByIndex.map { $0.frame.minY }
    XCTAssertTrue(title.contains { $0 > 40 && $0 < 140 }, "the title is at the top after a scrolled page, not at \(title)")
    tab("Ahead", in: safari)
    find("19 days", in: safari)
    shot("4 ahead")
    tab("Today", in: safari)
    find("B2-304", in: safari)
    addToHomeScreen()
    openIcon()
    find("B2-304", in: app, wait: 20)
    shot("9 from the icon")
    tab("You", in: app)
    find("Home Screen", in: app)
    // Long enough for the service worker to keep the files.
    sleep(4)
  }

  func addToHomeScreen() {
    // Safari tucks its bar away on a scroll down; a pull back brings it out.
    safari.swipeDown(velocity: .slow)
    sleep(1)
    // Its cross is only there once the sheet is at full height, so wait for a row.
    let sheet = safari.descendants(matching: .any).matching(identifier: "actionGroupCell").firstMatch
    for _ in 0..<3 where !sheet.exists {
      XCTAssertTrue(press(["MoreMenuButton", "More"], in: safari), "no More button\n\(safari.debugDescription)")
      names(safari, "5 menu")
      _ = press(["ShareButton", "Share"], in: safari, wait: 4)
      _ = sheet.waitForExistence(timeout: 20)
    }
    if !sheet.exists { shot("no sheet") }
    XCTAssertTrue(sheet.exists, "no share sheet\n\(safari.debugDescription)")
    names(safari, "6 share")
    if !press(["Add to Home Screen"], in: safari, wait: 4) {
      _ = press(["View More", "More", "Edit Actions…"], in: safari, wait: 2)
      safari.swipeUp()
      names(safari, "7 share, lower")
      XCTAssertTrue(press(["Add to Home Screen"], in: safari), "no Add to Home Screen\n\(safari.debugDescription)")
    }
    names(safari, "8 add")
    // Grey until Safari has fetched the icon.
    XCTAssertTrue(press(["Add"], in: safari, wait: 40), "no Add\n\(safari.debugDescription)")
    XCTAssertTrue(safari.navigationBars["Add to Home Screen"].waitForNonExistence(timeout: 20), "the sheet stayed open")
    sleep(2)
  }

  // The workflow stops the server before this one.
  func test2Offline() {
    app.terminate()
    openIcon()
    find("B2-304", in: app, wait: 20)
    shot("10 offline")
  }

  func openIcon() {
    XCUIDevice.shared.press(.home)
    sleep(1)
    let icon = home.icons["Clear"]
    for _ in 0..<4 where !(icon.exists && icon.isHittable) {
      home.swipeLeft()
      sleep(1)
    }
    shot("icon")
    XCTAssertTrue(icon.exists, "no icon\n\(home.debugDescription)")
    icon.tap()
  }
}
