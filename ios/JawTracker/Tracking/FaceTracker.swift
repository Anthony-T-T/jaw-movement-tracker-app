import ARKit
import QuartzCore

/// Runs ARKit face tracking and reports one `RawFace` per frame (nil when no face).
final class FaceTracker: NSObject, ARSessionDelegate {
    let session = ARSession()
    var onFrame: ((RawFace?, TimeInterval) -> Void)?

    /// Index of the chin-tip vertex in ARKit's face mesh (same topology every frame).
    private var chinIndex: Int?

    static var isSupported: Bool { ARFaceTrackingConfiguration.isSupported }

    func start() {
        guard Self.isSupported else { return }
        let config = ARFaceTrackingConfiguration()
        config.maximumNumberOfTrackedFaces = 1
        config.isLightEstimationEnabled = false
        session.delegate = self
        session.run(config, options: [.resetTracking, .removeExistingAnchors])
    }

    func pause() {
        session.pause()
    }

    func session(_ session: ARSession, didUpdate anchors: [ARAnchor]) {
        guard let face = anchors.compactMap({ $0 as? ARFaceAnchor }).first else { return }
        let t = CACurrentMediaTime()
        guard face.isTracked else {
            onFrame?(nil, t)
            return
        }
        onFrame?(Self.raw(from: face, chinIndex: &chinIndex), t)
    }

    func session(_ session: ARSession, didRemove anchors: [ARAnchor]) {
        if anchors.contains(where: { $0 is ARFaceAnchor }) {
            onFrame?(nil, CACurrentMediaTime())
        }
    }

    private static func raw(from face: ARFaceAnchor, chinIndex: inout Int?) -> RawFace {
        let b = face.blendShapes
        func v(_ k: ARFaceAnchor.BlendShapeLocation) -> Double { b[k]?.doubleValue ?? 0 }

        let verts = face.geometry.vertices
        if chinIndex == nil || chinIndex! >= verts.count {
            chinIndex = findChin(verts)
        }
        let chin = verts[chinIndex ?? 0]

        return RawFace(
            smile: (v(.mouthSmileLeft) + v(.mouthSmileRight)) / 2,
            pucker: v(.mouthPucker),
            jawOpen: v(.jawOpen),
            jawSide: max(v(.jawLeft), v(.jawRight)),
            teethShow: (v(.mouthUpperUpLeft) + v(.mouthUpperUpRight) + v(.mouthLowerDownLeft) + v(.mouthLowerDownRight)) / 4,
            chinX: Double(chin.x),
            chinY: Double(chin.y)
        )
    }

    /// The lowest vertex on the face's midline is the tip of the chin.
    static func findChin(_ verts: [SIMD3<Float>]) -> Int {
        var best = 0
        var bestY = Float.greatestFiniteMagnitude
        for (i, p) in verts.enumerated() where abs(p.x) < 0.004 && p.y < bestY {
            best = i
            bestY = p.y
        }
        return best
    }
}
