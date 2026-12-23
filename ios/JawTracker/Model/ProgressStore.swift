import Foundation

/// Settings and daily progress, saved as JSON in the app's own storage on this
/// phone. The format matches the web version's backup file, so a web backup can
/// be imported.
struct AppSettings: Codable, Equatable {
    var openFactor = 1.0 // correction from a ruler check of jaw opening
    var sensitivity = 1.0 // multiplies detection thresholds; lower = easier to trigger
    var holdSec = 5.0
    var reps = 10
    var setsPerDay = 3
    var sound = true
    var showDebug = false

    init() {}

    // Tolerate missing or extra keys so older and web backups still load.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let d = AppSettings()
        openFactor = (try? c.decodeIfPresent(Double.self, forKey: .openFactor)) ?? d.openFactor
        sensitivity = (try? c.decodeIfPresent(Double.self, forKey: .sensitivity)) ?? d.sensitivity
        holdSec = (try? c.decodeIfPresent(Double.self, forKey: .holdSec)) ?? d.holdSec
        reps = (try? c.decodeIfPresent(Int.self, forKey: .reps)) ?? d.reps
        setsPerDay = (try? c.decodeIfPresent(Int.self, forKey: .setsPerDay)) ?? d.setsPerDay
        sound = (try? c.decodeIfPresent(Bool.self, forKey: .sound)) ?? d.sound
        showDebug = (try? c.decodeIfPresent(Bool.self, forKey: .showDebug)) ?? d.showDebug
    }
}

struct ExerciseCount: Codable, Equatable {
    var reps = 0
}

struct RomRecord: Codable, Equatable {
    var open: [Double] = []
    var left: [Double] = []
    var right: [Double] = []
}

struct DayRecord: Codable, Equatable {
    var ex: [String: ExerciseCount] = [:]
    var rom = RomRecord()

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        ex = (try? c.decodeIfPresent([String: ExerciseCount].self, forKey: .ex)) ?? [:]
        rom = (try? c.decodeIfPresent(RomRecord.self, forKey: .rom)) ?? RomRecord()
    }
}

struct AppData: Codable, Equatable {
    var settings = AppSettings()
    var days: [String: DayRecord] = [:]
}

enum DayLevel {
    case none, partial, full
}

struct DaySummary {
    struct PerExercise: Identifiable {
        let id: String
        let reps: Int
        let sets: Int
    }

    let key: String
    let perExercise: [PerExercise]
    let totalReps: Int
    let fullSets: Int
    let target: Int
    let level: DayLevel
    let bestOpen: Double?
    let bestLeft: Double?
    let bestRight: Double?
}

enum DayKey {
    private static let formatter: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    static func of(_ date: Date = Date()) -> String {
        formatter.timeZone = .current
        return formatter.string(from: date)
    }

    static func date(_ key: String) -> Date? {
        formatter.timeZone = .current
        return formatter.date(from: key)
    }
}

final class ProgressStore: ObservableObject {
    @Published private(set) var data = AppData()
    private let fileURL: URL?

    /// `fileURL == nil` keeps everything in memory (used by tests).
    init(fileURL: URL? = ProgressStore.defaultURL) {
        self.fileURL = fileURL
        if let fileURL, let raw = try? Data(contentsOf: fileURL),
           let decoded = try? JSONDecoder().decode(AppData.self, from: raw) {
            data = decoded
        }
    }

    static var defaultURL: URL? {
        guard let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else { return nil }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("progress.json")
    }

    var settings: AppSettings {
        get { data.settings }
        set {
            data.settings = newValue
            save()
        }
    }

    private func save() {
        guard let fileURL, let raw = try? JSONEncoder().encode(data) else { return }
        try? raw.write(to: fileURL, options: .atomic)
    }

    func day(_ key: String = DayKey.of()) -> DayRecord {
        var d = data.days[key] ?? DayRecord()
        for id in Exercise.ids where d.ex[id] == nil { d.ex[id] = ExerciseCount() }
        return d
    }

    func addRep(_ id: String, day key: String = DayKey.of()) {
        var d = day(key)
        d.ex[id, default: ExerciseCount()].reps += 1
        data.days[key] = d
        save()
    }

    enum RomKind { case open, left, right }

    /// Record the peak measurement (mm) of one completed hold.
    func addRom(_ kind: RomKind, _ mm: Double, day key: String = DayKey.of()) {
        guard mm.isFinite else { return }
        var d = day(key)
        let v = (mm * 10).rounded() / 10
        switch kind {
        case .open: d.rom.open.append(v)
        case .left: d.rom.left.append(v)
        case .right: d.rom.right.append(v)
        }
        data.days[key] = d
        save()
    }

    func reps(_ id: String, day key: String = DayKey.of()) -> Int {
        day(key).ex[id]?.reps ?? 0
    }

    /// Completed sets of one exercise on a day.
    func sets(_ id: String, day key: String = DayKey.of()) -> Int {
        reps(id, day: key) / max(1, settings.reps)
    }

    func summary(_ key: String = DayKey.of()) -> DaySummary {
        let d = day(key)
        let per = Exercise.ids.map { id in
            DaySummary.PerExercise(id: id, reps: d.ex[id]?.reps ?? 0, sets: sets(id, day: key))
        }
        let total = per.reduce(0) { $0 + $1.reps }
        // A full set means every exercise got its reps in, so the day's count is
        // the exercise with the fewest sets.
        let full = per.map(\.sets).min() ?? 0
        let target = settings.setsPerDay
        let level: DayLevel = total == 0 ? .none : full >= target ? .full : .partial
        return DaySummary(key: key, perExercise: per, totalReps: total, fullSets: full, target: target,
                          level: level, bestOpen: d.rom.open.max(), bestLeft: d.rom.left.max(),
                          bestRight: d.rom.right.max())
    }

    /// Days that have any data, oldest first.
    var dayKeys: [String] { data.days.keys.sorted() }

    /// Consecutive days (ending today, or yesterday if today isn't done) with all sets done.
    func streak(today: Date = Date()) -> Int {
        let cal = Calendar.current
        var d = today
        if summary(DayKey.of(d)).level != .full { d = cal.date(byAdding: .day, value: -1, to: d)! }
        var n = 0
        while summary(DayKey.of(d)).level == .full {
            n += 1
            d = cal.date(byAdding: .day, value: -1, to: d)!
        }
        return n
    }

    func exportJSON() -> Data {
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        return (try? enc.encode(data)) ?? Data()
    }

    func importJSON(_ raw: Data) throws {
        data = try JSONDecoder().decode(AppData.self, from: raw)
        save()
    }

    func reset() {
        data = AppData()
        save()
    }
}
