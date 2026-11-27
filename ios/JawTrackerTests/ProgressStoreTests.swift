import XCTest
@testable import JawTracker

final class ProgressStoreTests: XCTestCase {
    let day = "2026-11-27"

    func testDayLevelGoesNonePartialFull() {
        let s = ProgressStore(fileURL: nil)
        XCTAssertEqual(s.summary(day).level, .none)
        for _ in 0..<10 { for id in Exercise.ids { s.addRep(id, day: day) } }
        XCTAssertEqual(s.summary(day).fullSets, 1)
        XCTAssertEqual(s.summary(day).level, .partial)
        for _ in 0..<20 { for id in Exercise.ids { s.addRep(id, day: day) } }
        XCTAssertEqual(s.summary(day).fullSets, 3)
        XCTAssertEqual(s.summary(day).level, .full)
    }

    func testSetOnlyCountsWhenEveryExerciseIsDone() {
        let s = ProgressStore(fileURL: nil)
        for _ in 0..<30 { s.addRep("jawOpen", day: day) }
        XCTAssertEqual(s.sets("jawOpen", day: day), 3)
        XCTAssertEqual(s.summary(day).fullSets, 0)
        XCTAssertEqual(s.summary(day).level, .partial)
    }

    func testBestRangeOfMotionSurvivesReload() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".json")
        defer { try? FileManager.default.removeItem(at: url) }
        let a = ProgressStore(fileURL: url)
        a.addRom(.open, 31.24, day: day)
        a.addRom(.open, 35.0, day: day)
        a.addRom(.left, 6.1, day: day)
        let b = ProgressStore(fileURL: url)
        let s = b.summary(day)
        XCTAssertEqual(s.bestOpen, 35.0)
        XCTAssertEqual(s.bestLeft, 6.1)
        XCTAssertNil(s.bestRight)
    }

    func testImportsWebBackup() throws {
        let web = """
        {"settings":{"ipdMm":null,"autoIpdMm":63.5,"openFactor":1,"sensitivity":1,"holdSec":5,"reps":10,"setsPerDay":3,"sound":true},
         "days":{"2026-10-07":{"ex":{"smileTeeth":{"reps":12},"pucker":{"reps":3}},"rom":{"open":[38.2],"left":[],"right":[5.5]}}}}
        """
        let s = ProgressStore(fileURL: nil)
        try s.importJSON(Data(web.utf8))
        XCTAssertEqual(s.reps("smileTeeth", day: "2026-10-07"), 12)
        XCTAssertEqual(s.summary("2026-10-07").bestOpen, 38.2)
        XCTAssertEqual(s.summary("2026-10-07").bestRight, 5.5)
        XCTAssertThrowsError(try s.importJSON(Data("{\"nope\":1}".utf8)))
    }

    func testExportRoundTrip() throws {
        let a = ProgressStore(fileURL: nil)
        a.addRep("pucker", day: "2026-10-01")
        let b = ProgressStore(fileURL: nil)
        try b.importJSON(a.exportJSON())
        XCTAssertEqual(b.reps("pucker", day: "2026-10-01"), 1)
    }
}
