import XCTest

final class StagingUITests: XCTestCase {
    @MainActor func testStaging() throws {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "com.mcpemails.staging")
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        func item(_ id: String) -> XCUIElement {
            app.descendants(matching: .any).matching(identifier: id).firstMatch
        }
        func wait(_ id: String) {
            XCTAssertTrue(item(id).waitForExistence(timeout: 25), "Missing \(id)")
        }
        func tap(_ id: String) {
            print("UX_CHECK \(id)")
            wait(id)
            XCTAssertTrue(item(id).wait(for: \.isHittable, toEqual: true, timeout: 6))
            item(id).tap()
            Thread.sleep(forTimeInterval: 0.6)
        }
        func preferences() {
            tap("open-settings")
            tap("settings-notifications")
            XCTAssertTrue(item("approval-push").label.contains("Tap to turn off"))
            XCTAssertFalse(item("settings-mailbox-1").exists)
            tap("settings-mailbox-0")
            wait("show-details")
        }
        func verify(_ details: String, _ quiet: String) {
            for (id, expected) in [("show-details", details), ("quiet-hours", quiet)] {
                let expectedValue = NSPredicate(format: "value == %@", expected)
                let changed = XCTNSPredicateExpectation(predicate: expectedValue, object: item(id))
                XCTAssertEqual(XCTWaiter.wait(for: [changed], timeout: 5), .completed)
            }
        }
        app.terminate()
        app.launch()
        wait("open-settings")
        XCTAssertFalse(item("attention-approval-0").exists)
        // Give the foreground registration time to refresh the extension grant.
        if mode == "expanded" { Thread.sleep(forTimeInterval: 6) }
        if mode == "background" || mode == "expanded" { XCUIDevice.shared.press(.home) }
        if mode == "cold" { app.terminate() }
        Thread.sleep(forTimeInterval: 1)
        print("UX_TRIGGER")
        if mode == "foreground" || mode == "peer" || mode == "schedule" {
            wait("approval-notification")
            let row = "attention-approval-0"
            wait(row)
            XCTAssertTrue(item(row).label.contains(subject))
            tap(row)
        } else {
            let alert = springboard.descendants(matching: .any).matching(
                NSPredicate(format: "label CONTAINS[c] 'An approval is ready for review'")
            ).firstMatch
            XCTAssertTrue(alert.waitForExistence(timeout: 30))
            XCTAssertFalse(alert.label.contains(subject) || alert.label.contains("@"))
            print("UX_PASS generic banner")
            if mode == "expanded" {
                alert.press(forDuration: 1.3)
                let detail = springboard.descendants(matching: .any).matching(
                    NSPredicate(format: "label CONTAINS %@", subject)
                ).firstMatch
                XCTAssertTrue(detail.waitForExistence(timeout: 15))
                XCTAssertTrue(springboard.buttons["Review"].waitForExistence(timeout: 5))
                springboard.buttons["Review"].tap()
                print("UX_PASS expanded review")
            } else {
                alert.tap()
            }
        }
        wait("reject-draft")
        XCTAssertTrue(app.staticTexts[subject].waitForExistence(timeout: 5))
        print("UX_PASS exact review \(mode)")
        if mode == "peer" {
            tap("edit-draft")
            wait("cancel-draft")
            print("UX_PEER")
            wait("request-close")
            XCTAssertFalse(item("approve-draft").exists)
            tap("request-close")
            wait("open-settings")
            print("UX_COMPLETE peer")
            return
        }
        if mode != "foreground" {
            if mode == "schedule" {
                // Never tap an immediate-send action here.
                XCTAssertTrue(item("approve-draft").label.contains("Approve schedule"))
                tap("approve-draft")
            } else {
                tap("reject-draft")
            }
            if item("cancel-decision").waitForExistence(timeout: 2) {
                tap("cancel-decision")
            } else {
                let cancel = app.alerts.buttons["Cancel"]
                XCTAssertTrue(cancel.waitForExistence(timeout: 5))
                cancel.tap()
            }
            XCTAssertTrue(item("cancel-decision").waitForNonExistence(timeout: 5))
            XCTAssertTrue(app.alerts.firstMatch.waitForNonExistence(timeout: 5))
            XCTAssertTrue(item("approve-draft").wait(for: \.isHittable, toEqual: true, timeout: 6))
            print("UX_PASS protected cancellation")
        }
        if mode == "foreground" {
            tap("reject-draft")
            if item("confirm-decision").waitForExistence(timeout: 2) {
                tap("confirm-decision")
            } else {
                let reject = app.alerts.buttons["Reject"]
                if reject.waitForExistence(timeout: 2) { reject.tap() }
            }
            wait("open-settings")
            preferences()
            verify("1", "0")
            tap("show-details")
            tap("quiet-hours")
            tap("BackButton")
            tap("settings-mailbox-0")
            verify("0", "1")
            app.terminate()
            app.launch()
            preferences()
            verify("0", "1")
            tap("show-details")
            tap("quiet-hours")
            verify("1", "0")
            Thread.sleep(forTimeInterval: 3)
            tap("BackButton")
            tap("BackButton")
            print("UX_PASS autosave")
        }
        tap("BackButton")
        wait("open-settings")
        print("UX_COMPLETE \(mode)")
    }
}
