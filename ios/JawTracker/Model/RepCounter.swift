import Foundation

/// Counts held repetitions.
///
/// States:
/// - `ready`: waiting for the movement to start
/// - `arming`: movement detected, confirming it isn't a flicker
/// - `holding`: timer running
/// - `release`: hold finished; waiting for you to relax before the next rep
/// - `done`: all reps finished
///
/// For sided exercises (left then right), one rep is a full hold on each side in order.
struct RepCounter {
    enum State: Equatable { case ready, arming, holding, release, done }

    enum Event: Equatable {
        case holdStart(Side?)
        case holdBroken(Side?, held: TimeInterval)
        case holdComplete(Side?)
        case repComplete(Int)
        case released
        case done
    }

    let holdTime: TimeInterval
    let reps: Int
    let start: Double
    let stop: Double
    let sided: Bool
    var armTime: TimeInterval = 0.2
    var graceTime: TimeInterval = 0.5

    private(set) var state: State = .ready
    private(set) var repsDone = 0
    private(set) var side: Side?
    private(set) var holdStart: TimeInterval = 0
    private var since: TimeInterval = 0
    private var lowSince: TimeInterval?
    private var releaseSide: Side?

    init(holdTime: TimeInterval = 5, reps: Int = 10, start: Double, stop: Double, sided: Bool = false) {
        self.holdTime = holdTime
        self.reps = reps
        self.start = start
        self.stop = stop
        self.sided = sided
        self.side = sided ? .left : nil
    }

    /// Fraction of the current hold completed, 0...1.
    func progress(at t: TimeInterval) -> Double {
        switch state {
        case .holding: return min(1, (t - holdStart) / holdTime)
        case .release, .done: return 1
        default: return 0
        }
    }

    /// Feed one frame. Pass `nil` when no face is visible.
    mutating func update(at t: TimeInterval, score: Score?) -> [Event] {
        var events: [Event] = []
        let s = score?.value(for: side)

        switch state {
        case .done:
            break

        case .ready:
            if let s, s >= start {
                state = .arming
                since = t
            }

        case .arming:
            if s == nil || s! < start {
                state = .ready
            } else if t - since >= armTime {
                state = .holding
                holdStart = t
                lowSince = nil
                events.append(.holdStart(side))
            }

        case .holding:
            let low = s == nil || s! < stop
            if low {
                if lowSince == nil { lowSince = t }
                if t - lowSince! >= graceTime {
                    state = .ready
                    events.append(.holdBroken(side, held: t - holdStart))
                    break
                }
            } else {
                lowSince = nil
            }
            if t - holdStart >= holdTime {
                let heldSide = side
                events.append(.holdComplete(heldSide))
                var repDone = true
                if sided {
                    repDone = side == .right
                    side = side == .left ? .right : .left
                }
                if repDone {
                    repsDone += 1
                    events.append(.repComplete(repsDone))
                }
                if repsDone >= reps {
                    state = .done
                    events.append(.done)
                } else {
                    state = .release
                    releaseSide = heldSide
                }
            }

        case .release:
            // Wait until the movement that was just held has been let go.
            let prev = score?.value(for: releaseSide)
            if prev == nil || prev! < stop {
                state = .ready
                events.append(.released)
            }
        }
        return events
    }
}
