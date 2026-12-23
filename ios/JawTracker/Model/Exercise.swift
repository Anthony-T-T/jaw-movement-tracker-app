import Foundation

enum Side: String, Codable {
    case left, right

    var label: String { self == .left ? "left" : "right" }
}

/// Which range-of-motion measurement an exercise records.
enum MeasureKind {
    case opening, shift
}

/// The detection value for one frame: a single number, or one per side.
enum Score: Equatable {
    case single(Double)
    case sided(left: Double, right: Double)

    func value(for side: Side?) -> Double {
        switch self {
        case .single(let v): return v
        case .sided(let l, let r): return side == .right ? r : l
        }
    }
}

/// Face measurements for one camera frame (see `Measurer`).
struct FaceMetrics: Equatable {
    var smile: Double = 0
    var pucker: Double = 0
    var jawOpen: Double = 0
    var jawSide: Double = 0
    var teethShow: Double = 0
    /// Chin drop from rest in mm, once a resting position is known.
    var openMm: Double?
    /// Sideways chin movement from rest in mm. Positive = toward your own left.
    var shiftMm: Double?

    var lipsClosed: Bool { teethShow < 0.15 && jawOpen < 0.15 }
}

/// One exercise. A hold starts when the score rises above `start` and keeps
/// going while it stays above `stop` (hysteresis, so small wobbles don't break it).
struct Exercise: Identifiable {
    let id: String
    let name: String
    let cue: String
    let start: Double
    let stop: Double
    var sided = false
    var measure: MeasureKind?
    let score: (FaceMetrics) -> Score

    static let all: [Exercise] = [
        Exercise(id: "smileClosed", name: "Closed-mouth smile",
                 cue: "Smile as wide as you can with your lips together.",
                 start: 0.45, stop: 0.25,
                 score: { .single($0.lipsClosed ? $0.smile : 0) }),
        Exercise(id: "smileTeeth", name: "Smile with teeth",
                 cue: "Smile as big as you can, showing your teeth.",
                 start: 0.45, stop: 0.25,
                 score: { .single($0.lipsClosed ? 0 : $0.smile) }),
        Exercise(id: "showTeeth", name: "Show teeth",
                 cue: "Pull your lips back and show as much of your teeth as you can.",
                 start: 0.35, stop: 0.2,
                 score: { .single($0.teethShow) }),
        Exercise(id: "pucker", name: "Pucker",
                 cue: "Pucker your lips forward as far as you can.",
                 start: 0.5, stop: 0.3,
                 score: { .single($0.pucker) }),
        Exercise(id: "jawOpen", name: "Jaw open",
                 cue: "Open your mouth as wide as you comfortably can.",
                 start: 0.35, stop: 0.15, measure: .opening,
                 score: { .single($0.jawOpen) }),
        // Shift scores are mm of chin movement away from your resting position.
        Exercise(id: "lateral", name: "Jaw shift left / right",
                 cue: "Slide your lower jaw to your left and hold, then to your right and hold.",
                 start: 3, stop: 1.5, sided: true, measure: .shift,
                 score: { m in
                     let s = m.shiftMm ?? 0
                     return .sided(left: s, right: -s)
                 }),
    ]

    static let ids = all.map(\.id)

    static func byId(_ id: String) -> Exercise? { all.first { $0.id == id } }
}
