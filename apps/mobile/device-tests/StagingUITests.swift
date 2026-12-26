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
                            check("BackButton", tap: true)
                            check("demo-review")
                        default: check("demo-register")
                        }
                        check("BackButton", tap: true)
                        check(id)
                    }
                    check("BackButton", tap: true)
                    check("welcome-start")
                case "open-settings":
                    check("open-settings", tap: true)
                    let pages = [("mailboxes", "Inboxes", "mailbox-rule"), ("approvals", "Ask me before sending", "rule-dashboard"),
                                 ("notifications", "Notifications", "web-notifications")]
                    for (page, title, first) in pages {
                        check("settings-" + page, tap: true)
                        XCTAssertTrue(app.navigationBars[title].waitForExistence(timeout: 5), "Missing \(title)")
                        // Several inboxes are listed. With one, its settings are on the page itself.
                        let inbox = "settings-mailbox-0"
                        let listed = element(inbox).waitForExistence(timeout: 2) && element(inbox).isHittable
                        if listed { check(inbox, tap: true) }
                        if element(first).waitForExistence(timeout: 2) {
                            check(first)
                            switch page {
                            case "mailboxes":
                                check("mailbox-alerts")
                                if element("mailbox-reconnect").exists { check("mailbox-reconnect") }
                            case "approvals":
                                check("rule-off")
                            default:
                                check("show-details")
                                check("quiet-hours")
                                XCTAssertFalse(element("save-settings").exists)
                                XCTAssertFalse(app.buttons["Save changes"].exists)
                                print("UX_PASS no-save-button")
                            }
                        } else {
                            print("UX_SKIP \(title) first inbox unavailable")
                        }
                        if listed {
                            check("BackButton", tap: true)
                            XCTAssertTrue(app.navigationBars[title].waitForExistence(timeout: 5))
                        }
                        check("BackButton", tap: true)
                        check("settings-mailboxes")
                    }
                    check("BackButton", tap: true)
                    check("open-settings")
                    let tab = app.tabBars.buttons.element(boundBy: 2)
                    if tab.waitForExistence(timeout: 3) {
                        tab.tap()
                        check("activity-list")
                        for id in ["scheduled", "decisions", "failed", "all"] {
                            let filter = "activity-filter-" + id
                            check(filter, tap: true)
                            XCTAssertTrue(element(filter).wait(for: \.isSelected, toEqual: true, timeout: 4))
                            print("UX_SELECTED \(id)")
                        }
                        app.tabBars.buttons.element(boundBy: 0).tap()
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
