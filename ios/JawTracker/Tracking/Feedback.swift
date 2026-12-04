import AVFoundation
import UIKit

/// Short beeps and haptics for hold start / complete / broken.
final class Feedback {
    enum Cue { case start, complete, broken, done }

    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1)!
    private var started = false

    init() {
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: format)
    }

    private func ensureStarted() {
        guard !started else { return }
        // Mix with music and play even when the ring/silent switch is on, since
        // the beeps are how you know a hold is done without looking.
        try? AVAudioSession.sharedInstance().setCategory(.playback, options: [.mixWithOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        do {
            try engine.start()
            player.play()
            started = true
        } catch {
            started = false
        }
    }

    /// Notes as (frequency Hz, seconds), played back to back.
    private func tones(_ notes: [(Double, Double)]) {
        ensureStarted()
        guard started else { return }
        let rate = format.sampleRate
        let total = notes.reduce(0) { $0 + Int($1.1 * rate) + Int(0.02 * rate) }
        guard let buf = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(total)) else { return }
        buf.frameLength = AVAudioFrameCount(total)
        let out = buf.floatChannelData![0]
        var i = 0
        for (freq, dur) in notes {
            let n = Int(dur * rate)
            for k in 0..<n {
                // Quick fade in/out to avoid clicks.
                let env = min(1, Double(k) / (0.01 * rate), Double(n - k) / (0.03 * rate))
                out[i] = Float(0.25 * env * sin(2 * .pi * freq * Double(k) / rate))
                i += 1
            }
            for _ in 0..<Int(0.02 * rate) {
                out[i] = 0
                i += 1
            }
        }
        player.scheduleBuffer(buf, completionHandler: nil)
    }

    func play(_ cue: Cue, sound: Bool) {
        switch cue {
        case .start:
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            if sound { tones([(660, 0.12)]) }
        case .complete:
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            if sound { tones([(880, 0.12), (1175, 0.16)]) }
        case .broken:
            UINotificationFeedbackGenerator().notificationOccurred(.warning)
            if sound { tones([(220, 0.25)]) }
        case .done:
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            if sound { tones([(880, 0.12), (1175, 0.12), (1568, 0.22)]) }
        }
    }
}
