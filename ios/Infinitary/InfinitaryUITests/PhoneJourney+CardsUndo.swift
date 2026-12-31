import XCTest

/// The cards-undo part (scripts/phone-test-plan.ts), for the reports in #2904 and #2781 of a card's button pressed by mistake.
/// Result: with Swipe to decide off, a tapped choice and a tapped Got it wait 4 seconds with Undo in the count's place before
/// the computer hears them; Undo brings the card back with its pick and its words, and nothing goes; the next press sends the
/// waiting one first; leaving the app sends it; a card changed on the computer meanwhile comes back saying why; the minus goes
/// at once; and after the last card Undo stands there alone. The cards-swipe part taps a choice with the switch on.
/// Data: the disposable test home's cards (tests/helpers/phoneSwipeFixture.ts) and the actions it received.
extension PhoneJourney {
    func testCardPressWaits() async throws {
        try await launchJoined()
        let fixture = try await home("tap-wait-fixture")
        let berth = try XCTUnwrap(fixture["berth"] as? String)
        let flag = try XCTUnwrap(fixture["flag"] as? String)
        let slip = try XCTUnwrap(fixture["slip"] as? String)
        let aside = try XCTUnwrap(fixture["aside"] as? String)
        let note = try XCTUnwrap(fixture["note"] as? String)
        let undo = app.buttons["swipe-undo"].firstMatch

        // 1. Undo: a tapped choice takes its card away at once and waits; Undo brings it back with its pick and its words.
        showCard(berth)
        waitForShownBodyRevealed()
        let pick = app.webViews.matching(identifier: "card-body").firstMatch.staticTexts["Berth C"].firstMatch
        XCTAssertTrue(pick.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(pick)
        waitForAnsweredPhoneForm(in: app)
        let words = "Near the fuel dock"
        let reply = app.textFields["card-reply"]
        reveal(reply); focusForPhoneTyping(reply, in: app); reply.typeText(words)
        try await dismissKeyboardForProbe()
        picture("tap-undo-before")
        press("book-berth")
        XCTAssertTrue(undo.waitForPresence(timeout: 10), "A tapped choice must wait with Undo: \(app.debugDescription)")
        XCTAssertTrue(undo.label.hasSuffix("Book it"), "Undo must name the choice: \(undo.label)")
        XCTAssertTrue(cardHeading(flag).exists, "The next card must come up at once")
        picture("tap-undo-waiting")
        tapOnPhone(undo, orbiting: true)
        XCTAssertTrue(cardHeading(berth).waitForPresence(timeout: 10), "Undo must bring the card back: \(app.debugDescription)")
        XCTAssertTrue(undo.waitForAbsence(timeout: 10), "Undo must leave once pressed")
        try await staysTrue(4.5, "The choice Undo took back reached the computer") {
            let state = try await tapState()
            return state.open.contains("tap-berth") && state.sent["tap-berth"] == nil
        }
        waitForShownBodyRevealed()
        waitForAnsweredPhoneForm(in: app)
        XCTAssertEqual(reply.value as? String, words, "Undo must keep the words typed on the card")
        picture("tap-undo-back")

        // 2. The next press sends the waiting one first, and waits itself.
        press("book-berth")
        XCTAssertTrue(cardHeading(flag).waitForPresence(timeout: 10), app.debugDescription)
        waitForShownBodyRevealed()
        press("raise")
        let first = try await readPhoneUntil(10, interval: 0.1, read: { try await tapState() }) { $0.sent["tap-berth"] != nil }
        XCTAssertEqual(first.sent["tap-berth"], "book-berth", "The next press must send the waiting choice: \(first)")
        XCTAssertTrue(undo.label.hasSuffix("Raise it"), "Undo must name the newer choice: \(undo.label)")

        // 3. Leaving the app sends the waiting choice.
        XCUIDevice.shared.press(.home)
        try await waitForSent("tap-flag", "raise")
        app.activate()
        reach("Live", timeout: 20)
        XCTAssertFalse(undo.exists, "A choice that went offers no Undo")

        // 4. A card changed on the computer while its choice waits comes back, says why and sends nothing.
        showCard(slip)
        waitForShownBodyRevealed()
        press("open-slip")
        XCTAssertTrue(undo.waitForPresence(timeout: 10), app.debugDescription)
        _ = try await home("tap-wait-change")
        let notSent = app.staticTexts["swipe-not-sent"].firstMatch
        XCTAssertTrue(notSent.waitForPresence(timeout: 10), "A changed card must say it was not sent: \(app.debugDescription)")
        XCTAssertEqual(notSent.label, "Not sent: the card changed")
        XCTAssertTrue(cardHeading(slip).waitForPresence(timeout: 10), "The changed card must come back")
        XCTAssertFalse(undo.exists, "A dropped choice takes its Undo away")
        picture("tap-undo-changed")
        try await staysTrue(4.5, "The choice of the changed card reached the computer") {
            let state = try await tapState()
            return state.open.contains("tap-slip") && state.sent["tap-slip"] == nil
        }

        // 5. The minus goes at once, with no Undo.
        showCard(aside)
        waitForShownBodyRevealed()
        tapOnPhone(app.buttons["put-aside-card"])
        XCTAssertTrue(cardHeading(aside).waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertFalse(undo.exists, "Put aside answers nothing, so it has no Undo")
        let put = try await readPhoneUntil(10, read: { try await tapState() }) { $0.aside.contains("tap-aside") }
        XCTAssertTrue(put.aside.contains("tap-aside"), "The minus must reach the computer: \(put)")

        // 6. After the last card, a waiting Got it leaves Undo alone in the count's place, and Undo brings the note back.
        showCard(slip)
        waitForShownBodyRevealed()
        press("not-now")
        try await waitForSent("tap-slip", "not-now")
        XCTAssertTrue(cardHeading(note).waitForPresence(timeout: 10), app.debugDescription)
        waitForShownBodyRevealed()
        let gotIt = app.buttons["note-done"].firstMatch
        waitUntilEnabled(gotIt)
        tapOnPhone(gotIt)
        XCTAssertTrue(cardHeading(note).waitForAbsence(timeout: 10), "Got it must take the note away at once")
        XCTAssertTrue(undo.waitForPresence(timeout: 10), "Undo must stand alone after the last card: \(app.debugDescription)")
        XCTAssertFalse(app.buttons["next-card"].exists, "With no card left the arrows go")
        picture("tap-undo-alone")
        tapOnPhone(undo, orbiting: true)
        XCTAssertTrue(cardHeading(note).waitForPresence(timeout: 10), "Undo must bring the last card back: \(app.debugDescription)")
        try await staysTrue(4.5, "The Got it Undo took back reached the computer") { try await tapState().open.contains("tap-note") }
        waitForShownBodyRevealed()
        waitUntilEnabled(gotIt)
        tapOnPhone(gotIt)
        let read = try await readPhoneUntil(10, read: { try await tapState() }) { !$0.open.contains("tap-note") }
        XCTAssertFalse(read.open.contains("tap-note") || read.aside.contains("tap-note"), "Got it must close the note once it goes: \(read)")
        XCTAssertTrue(undo.waitForAbsence(timeout: 10), app.debugDescription)
    }

    /// Taps a choice of the shown card.
    private func press(_ action: String) {
        let button = app.buttons["card-action-\(action)"].firstMatch
        XCTAssertTrue(button.waitForPresence(timeout: 10), app.debugDescription)
        waitUntilEnabled(button)
        reveal(button)
        tapOnPhone(button)
    }

    private struct TapState { let open: [String], aside: [String], sent: [String: String] }

    private func tapState() async throws -> TapState {
        let raw = try await home("swipe-decide-state", method: "GET")
        let past = raw["pastActions"] as? [String: [String: Any]] ?? [:]
        return TapState(open: raw["openIds"] as? [String] ?? [], aside: raw["minimizedIds"] as? [String] ?? [],
                        sent: past.compactMapValues { $0["actionId"] as? String })
    }

    private func waitForSent(_ card: String, _ action: String) async throws {
        let state = try await readPhoneUntil(10, read: { try await tapState() }) { $0.sent[card] != nil }
        XCTAssertEqual(state.sent[card], action, "\(state)")
    }
}
