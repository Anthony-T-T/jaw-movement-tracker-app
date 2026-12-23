import XCTest
@testable import JawTracker

final class RepCounterTests: XCTestCase {
    /// Feeds a constant score for `duration` seconds at 30 fps.
    private func run(_ c: inout RepCounter, _ t: inout TimeInterval, _ duration: TimeInterval, _ score: Score?) -> [RepCounter.Event] {
        var events: [RepCounter.Event] = []
        let end = t + duration
        while t < end {
            events += c.update(at: t, score: score)
            t += 1.0 / 30
        }
        return events
    }

    func testCountsRepAfterFullHoldAndWaitsForRelease() {
        var c = RepCounter(holdTime: 5, reps: 10, start: 0.5, stop: 0.3)
        var t: TimeInterval = 0
        XCTAssertEqual(run(&c, &t, 1, .single(0.1)), [])
        XCTAssertEqual(run(&c, &t, 5.4, .single(0.8)), [.holdStart(nil), .holdComplete(nil), .repComplete(1)])
        // Still holding after the timer: no new rep until you relax.
        XCTAssertEqual(run(&c, &t, 6, .single(0.8)), [])
        XCTAssertEqual(c.state, .release)
        XCTAssertEqual(run(&c, &t, 0.2, .single(0.1)), [.released])
        _ = run(&c, &t, 5.4, .single(0.8))
        XCTAssertEqual(c.repsDone, 2)
    }

    func testFlickerDoesNotStartHold() {
        var c = RepCounter(holdTime: 5, reps: 10, start: 0.5, stop: 0.3)
        var t: TimeInterval = 0
        _ = run(&c, &t, 0.1, .single(0.8))
        XCTAssertEqual(run(&c, &t, 0.5, .single(0.1)), [])
        XCTAssertEqual(c.state, .ready)
    }

    func testLettingGoBreaksHoldButShortDipsAreForgiven() {
        var c = RepCounter(holdTime: 5, reps: 10, start: 0.5, stop: 0.3)
        var t: TimeInterval = 0
        XCTAssertEqual(run(&c, &t, 2, .single(0.8)), [.holdStart(nil)])
        XCTAssertEqual(run(&c, &t, 0.3, .single(0.1)), []) // shorter than the 0.5 s grace
        _ = run(&c, &t, 0.5, .single(0.4)) // between stop and start: still holding
        XCTAssertEqual(c.state, .holding)
        let ev = run(&c, &t, 0.8, .single(0.1))
        XCTAssertEqual(ev.count, 1)
        if case .holdBroken = ev[0] {} else { XCTFail("expected holdBroken, got \(ev)") }
        XCTAssertEqual(c.repsDone, 0)
    }

    func testLosingFaceCountsAsLettingGo() {
        var c = RepCounter(holdTime: 5, reps: 10, start: 0.5, stop: 0.3)
        var t: TimeInterval = 0
        _ = run(&c, &t, 1, .single(0.8))
        let ev = run(&c, &t, 1, nil)
        XCTAssertEqual(ev.count, 1)
        if case .holdBroken = ev[0] {} else { XCTFail("expected holdBroken, got \(ev)") }
    }

    func testLeftThenRightMakeOneRep() {
        var c = RepCounter(holdTime: 5, reps: 2, start: 3, stop: 1.5, sided: true)
        var t: TimeInterval = 0
        // Shifting right first does nothing: left comes first.
        XCTAssertEqual(run(&c, &t, 1, .sided(left: -4, right: 4)), [])
        XCTAssertEqual(run(&c, &t, 5.4, .sided(left: 4, right: -4)), [.holdStart(.left), .holdComplete(.left)])
        XCTAssertEqual(c.side, .right)
        // Sliding straight across releases the left and starts the right hold.
        XCTAssertEqual(run(&c, &t, 5.6, .sided(left: -4, right: 4)),
                       [.released, .holdStart(.right), .holdComplete(.right), .repComplete(1)])
        _ = run(&c, &t, 0.3, .sided(left: 0, right: 0))
        _ = run(&c, &t, 5.4, .sided(left: 4, right: -4))
        let ev = run(&c, &t, 5.6, .sided(left: -4, right: 4))
        XCTAssertTrue(ev.contains(.done))
        XCTAssertEqual(c.state, .done)
    }
}
