import XCTest

final class StagingUITests: XCTestCase {
    @MainActor func testStaging() throws {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "com.mcpemails.staging")
        app.activate()

        func element(_ id: String) -> XCUIElement {
            app.descendants(matching: .any).matching(identifier: id).firstMatch
        }
        func check(_ id: String, tap: Bool = false) {
            print("UX_CHECK \(id)")
            XCTAssertEqual(app.state, .runningForeground)
            let item = element(id)
            XCTAssertTrue(item.waitForExistence(timeout: 8), "Missing \(id)")
            if tap {
                XCTAssertTrue(item.wait(for: \.isHittable, toEqual: true, timeout: 5), "Inaccessible \(id)")
                item.tap()
            }
            print("UX_PASS \(id)")
        }
        let roots = ["welcome-start", "open-settings", "sign-in-register", "forgot-password"]
        let deadline = Date().addingTimeInterval(25)
        repeat {
            if let root = roots.first(where: { element($0).exists }) {
                switch root {
                case "welcome-start":
                    check("welcome-start", tap: true)
                    for id in ["demo-summary", "demo-followup", "demo-invoice", "demo-reply"] {
                        check(id, tap: true)
                        switch id {
                        case "demo-invoice": check("demo-pdf")
                        case "demo-reply":
                            check("demo-review", tap: true)
                            check("demo-approve")
                            check("demo-reject")
                            check("demo-back", tap: true)
                            check("demo-review")
                        default: check("demo-register")
                        }
                        check("demo-back", tap: true)
                        check(id)
                    }
                    check("demo-back", tap: true)
                    check("welcome-start")
                case "open-settings":
                    check("open-settings", tap: true)
                    for page in ["Mailboxes", "Approvals", "Notifications"] {
                        check("settings-" + page.lowercased(), tap: true)
                        XCTAssertTrue(app.navigationBars[page].waitForExistence(timeout: 5), "Missing \(page)")
                        let mailbox = "settings-mailbox-0"
                        if element(mailbox).waitForExistence(timeout: 2) && element(mailbox).isHittable {
                            check(mailbox, tap: true)
                            switch page {
                            case "Mailboxes":
                                check("mailbox-rule")
                                check("mailbox-alerts")
                                if element("mailbox-reconnect").exists { check("mailbox-reconnect") }
                            case "Approvals":
                                check("rule-dashboard")
                                check("rule-off")
                            default:
                                check("web-notifications")
                                check("show-details")
                                check("quiet-hours")
                                XCTAssertFalse(element("save-settings").exists)
                                XCTAssertFalse(app.buttons["Save changes"].exists)
                                print("UX_PASS no-save-button")
                            }
                            check("BackButton", tap: true)
                            XCTAssertTrue(app.navigationBars[page].waitForExistence(timeout: 5))
                        } else {
                            print("UX_SKIP \(page) first mailbox unavailable")
                        }
                        check("BackButton", tap: true)
                        check("settings-mailboxes")
                    }
                    check("BackButton", tap: true)
                    check("open-settings")
                    if element("open-activity").waitForExistence(timeout: 3) {
                        for _ in 0..<3 where !element("open-activity").isHittable {
                            app.swipeUp()
                        }
                        check("open-activity", tap: true)
                        check("activity-list")
                        for id in ["scheduled", "decisions", "failed", "all"] {
                            let filter = "activity-filter-" + id
                            check(filter, tap: true)
                            XCTAssertTrue(element(filter).wait(for: \.isSelected, toEqual: true, timeout: 4))
                            print("UX_SELECTED \(id)")
                        }
                        check("BackButton", tap: true)
                        check("open-settings")
                    } else {
                        print("UX_SKIP activity unavailable")
                    }
                case "sign-in-register":
                    check("password-sign-in", tap: true)
                    check("forgot-password")
                    check("BackButton", tap: true)
                    check("sign-in-register")
                default: check("forgot-password")
                }
                print("UX_COMPLETE \(root)")
                return
            }
            Thread.sleep(forTimeInterval: 0.4)
        } while Date() < deadline
        XCTFail("No supported start screen. Check staging build, device lock, onboarding and system prompts.")
    }
}
