import Foundation
import UIKit

/// Drives an exercise session: feeds camera frames to the rep counter, records
/// reps and measurements, and publishes what the session screen shows.
@MainActor
final class SessionModel: ObservableObject {
    let store: ProgressStore
    let tracker = FaceTracker()
    private let feedback = Feedback()
    private var measurer = Measurer()

    let queue: [Exercise]
    @Published private(set) var index = 0
    @Published private(set) var counter: RepCounter
    @Published private(set) var repsShown = 0
    @Published private(set) var status = ""
    @Published private(set) var faceVisible = false
    @Published private(set) var meter = 0.0 // 0...1, where 0.75 is the start threshold
    @Published private(set) var ring = 0.0
    @Published private(set) var ringText = ""
    @Published private(set) var nowMm: Double?
    @Published private(set) var peakMm: Double?
    @Published private(set) var debugText = ""
    @Published private(set) var finished = false

    private var offset = 0 // reps already done in this set before the session started
    private var flashText: String?
    private var flashUntil: TimeInterval = 0

    var exercise: Exercise { queue[index] }

    init(store: ProgressStore, queue: [Exercise]) {
        self.store = store
        self.queue = queue
        counter = RepCounter(start: 1, stop: 1)
        begin()
        tracker.onFrame = { [weak self] raw, t in
            MainActor.assumeIsolated { self?.handle(raw, at: t) }
        }
    }

    func start() {
        UIApplication.shared.isIdleTimerDisabled = true
        tracker.start()
    }

    func stop() {
        tracker.pause()
        UIApplication.shared.isIdleTimerDisabled = false
    }

    private func begin() {
        let s = store.settings
        let ex = exercise
        let done = store.reps(ex.id) % max(1, s.reps)
        offset = done
        counter = RepCounter(holdTime: s.holdSec, reps: s.reps - done,
                             start: ex.start * s.sensitivity, stop: ex.stop * s.sensitivity,
                             sided: ex.sided)
        repsShown = done
        measurer.reset()
        peakMm = nil
        nowMm = nil
        ring = 0
        ringText = ""
    }

    func next() {
        if index + 1 >= queue.count {
            finished = true
        } else {
            index += 1
            begin()
        }
    }

    func rezero() {
        measurer.reset()
        flash("Relax with your teeth together to set the zero point.")
    }

    private func flash(_ text: String) {
        flashText = text
        flashUntil = CACurrentMediaTime() + 2
    }

    var setTotal: Int { store.settings.reps }

    var bestToday: String {
        let s = store.summary()
        func f(_ v: Double?) -> String { v.map { String(format: "%.1f", $0) } ?? "–" }
        switch exercise.measure {
        case .opening: return "\(f(s.bestOpen)) mm"
        case .shift: return "L \(f(s.bestLeft)) · R \(f(s.bestRight))"
        case nil: return ""
        }
    }

    private func handle(_ raw: RawFace?, at t: TimeInterval) {
        guard !finished else { return }
        let ex = exercise
        let settings = store.settings
        faceVisible = raw != nil

        var metrics: FaceMetrics?
        if let raw {
            metrics = measurer.update(raw, openFactor: settings.openFactor, freeze: counter.state != .ready)
        }

        // Measured exercises need a resting position first.
        let needsRest = ex.measure != nil && !measurer.calibrated
        var score: Score?
        if let metrics {
            score = needsRest ? (ex.sided ? .sided(left: 0, right: 0) : .single(0)) : ex.score(metrics)
        }

        if let metrics, let kind = ex.measure {
            switch kind {
            case .opening: nowMm = metrics.openMm
            case .shift: nowMm = metrics.shiftMm
            }
        }

        let events = counter.update(at: t, score: score)

        if counter.state == .holding, let metrics, let kind = ex.measure, let score {
            let v: Double? = kind == .opening ? metrics.openMm : score.value(for: counter.side)
            if let v { peakMm = max(peakMm ?? v, v) }
        }

        for e in events {
            switch e {
            case .holdStart:
                peakMm = nil
                feedback.play(.start, sound: settings.sound)
            case .holdBroken(_, let held):
                feedback.play(.broken, sound: settings.sound)
                flash(String(format: "Hold lost at %.1f s. Try again.", held))
            case .holdComplete(let side):
                feedback.play(.complete, sound: settings.sound)
                if let peak = peakMm, let kind = ex.measure {
                    switch kind {
                    case .opening:
                        store.addRom(.open, peak)
                        RulerCheck.lastOpenHold = peak
                    case .shift:
                        store.addRom(side == .right ? .right : .left, peak)
                    }
                }
            case .repComplete:
                store.addRep(ex.id)
                repsShown = offset + counter.repsDone
            case .done:
                feedback.play(.done, sound: settings.sound)
                let doneIndex = index
                Task { @MainActor [weak self] in
                    try? await Task.sleep(nanoseconds: 900_000_000)
                    // Skip if you already moved on with the Skip button.
                    guard let self, self.index == doneIndex, !self.finished else { return }
                    self.next()
                }
            case .released:
                break
            }
        }

        // Meter, ring and status.
        let s = score?.value(for: counter.side) ?? 0
        meter = max(0, min(1, s / counter.start * 0.75))
        let side = counter.side?.label ?? ""
        var text: String
        if raw == nil {
            text = "Move so your whole face is in view."
            ring = 0
            ringText = ""
        } else if needsRest {
            text = "Relax with your teeth together for a moment…"
        } else {
            switch counter.state {
            case .holding:
                let left = max(0, settings.holdSec - (t - counter.holdStart))
                ring = counter.progress(at: t)
                ringText = "\(Int(left.rounded(.up)))"
                text = "Hold it…"
            case .release:
                ring = 1
                ringText = "✓"
                text = ex.sided ? "Good. Now shift to your \(side)." : "Good. Relax, then go again."
            case .done:
                ring = 1
                ringText = "✓"
                text = "Exercise complete!"
            case .ready, .arming:
                ring = 0
                ringText = ""
                text = ex.sided ? "Shift your jaw to your \(side)." : "Ready. Start the movement."
            }
        }
        if let f = flashText, t < flashUntil { text = f }
        if status != text { status = text }

        if settings.showDebug, let m = metrics {
            func r(_ v: Double?) -> String { v.map { String(format: "%.3f", $0) } ?? "–" }
            debugText = "state \(counter.state) side \(side) score \(r(s)) (start \(r(counter.start)) stop \(r(counter.stop)))\n"
                + "smile \(r(m.smile)) pucker \(r(m.pucker)) jawOpen \(r(m.jawOpen)) teeth \(r(m.teethShow)) jawSide \(r(m.jawSide))\n"
                + "openMm \(r(m.openMm)) shiftMm \(r(m.shiftMm)) rest \(measurer.calibrated)"
        }
    }
}

enum RulerCheck {
    /// Peak of the last completed jaw-open hold, compared with a ruler in Settings.
    static var lastOpenHold: Double?
}
