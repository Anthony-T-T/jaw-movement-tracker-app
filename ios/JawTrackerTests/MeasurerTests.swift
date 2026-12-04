import XCTest
@testable import JawTracker

final class MeasurerTests: XCTestCase {
    private func rest(_ x: Double = 0.001, _ y: Double = -0.09) -> RawFace {
        RawFace(chinX: x, chinY: y)
    }

    func testNoMillimetresUntilRestIsLearned() {
        var m = Measurer()
        XCTAssertNil(m.update(rest()).openMm)
        for _ in 0..<20 { _ = m.update(rest()) }
        XCTAssertTrue(m.calibrated)
        XCTAssertEqual(m.update(rest()).openMm ?? -1, 0, accuracy: 0.01)
    }

    func testOpeningAndShiftInMillimetres() {
        var m = Measurer()
        for _ in 0..<20 { _ = m.update(rest()) }
        // Chin 30 mm lower with the jaw open.
        let open = m.update(RawFace(jawOpen: 0.8, chinX: 0.001, chinY: -0.12), freeze: true)
        XCTAssertEqual(open.openMm ?? 0, 30, accuracy: 0.01)
        // Chin 6 mm toward your left (+x in ARKit face coordinates).
        let left = m.update(RawFace(jawSide: 0.5, chinX: 0.007, chinY: -0.09), freeze: true)
        XCTAssertEqual(left.shiftMm ?? 0, 6, accuracy: 0.01)
        XCTAssertEqual(Exercise.byId("lateral")!.score(left), .sided(left: left.shiftMm!, right: -left.shiftMm!))
    }

    func testHeldShiftNeverBecomesRest() {
        var m = Measurer()
        for _ in 0..<20 { _ = m.update(rest()) }
        // A 5 mm shift held for a long time with blendshapes reading "relaxed".
        var last: FaceMetrics?
        for _ in 0..<300 { last = m.update(rest(0.006)) }
        XCTAssertEqual(last?.shiftMm ?? 0, 5, accuracy: 0.05)
    }

    func testRulerCorrectionScalesOpening() {
        var m = Measurer()
        for _ in 0..<20 { _ = m.update(rest()) }
        let r = m.update(RawFace(jawOpen: 0.8, chinX: 0.001, chinY: -0.13), openFactor: 0.9, freeze: true)
        XCTAssertEqual(r.openMm ?? 0, 36, accuracy: 0.01)
    }

    func testChinIsLowestMidlineVertex() {
        let verts: [SIMD3<Float>] = [[0, 0, 0], [0.02, -0.2, 0], [0.001, -0.09, 0.01], [-0.002, -0.05, 0]]
        XCTAssertEqual(FaceTracker.findChin(verts), 2)
    }
}
