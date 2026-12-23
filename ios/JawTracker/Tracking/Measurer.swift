import Foundation

/// Raw numbers from one face-tracking frame.
struct RawFace: Equatable {
    var smile: Double = 0
    var pucker: Double = 0
    var jawOpen: Double = 0
    var jawSide: Double = 0
    var teethShow: Double = 0
    /// Chin point in head-fixed face coordinates, metres. +x = your own left, +y = up.
    var chinX: Double = 0
    var chinY: Double = 0
}

/// Learns your resting jaw position (teeth together, jaw centred) and turns the
/// chin position into mm of opening and sideways shift from that rest.
///
/// ARKit reports the face mesh in a head-fixed coordinate system measured by the
/// depth camera, so moving your head or the phone doesn't change these numbers.
struct Measurer {
    private(set) var restX: Double?
    private(set) var restY: Double?
    private(set) var restFrames = 0

    var calibrated: Bool { restFrames >= 15 }

    /// Forget the resting position; it is re-learned from the next relaxed frames.
    mutating func reset() {
        restX = nil
        restY = nil
        restFrames = 0
    }

    /// `freeze` stops the resting position from being updated (used while a hold
    /// is in progress so a slow, steady shift isn't mistaken for "rest").
    mutating func update(_ r: RawFace, openFactor: Double = 1, freeze: Bool = false) -> FaceMetrics {
        var atRest = !freeze && r.jawOpen < 0.06 && r.jawSide < 0.1 && r.pucker < 0.4 && r.teethShow < 0.15
        if atRest, calibrated, let rx = restX, let ry = restY {
            // Once we have a rest position, only nudge it with frames that are
            // already within 1.5 mm of it, so a held shift never becomes "rest".
            atRest = abs(r.chinX - rx) < 0.0015 && abs(r.chinY - ry) < 0.0015
        }
        if atRest {
            let a = restFrames < 15 ? 0.3 : 0.03
            restX = restX.map { $0 + a * (r.chinX - $0) } ?? r.chinX
            restY = restY.map { $0 + a * (r.chinY - $0) } ?? r.chinY
            restFrames += 1
        }

        var m = FaceMetrics(smile: r.smile, pucker: r.pucker, jawOpen: r.jawOpen,
                            jawSide: r.jawSide, teethShow: r.teethShow)
        if calibrated, let rx = restX, let ry = restY {
            m.openMm = max(0, (ry - r.chinY) * 1000 * openFactor)
            m.shiftMm = (r.chinX - rx) * 1000
        }
        return m
    }
}
