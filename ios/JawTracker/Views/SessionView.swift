import SwiftUI

struct SessionView: View {
    @StateObject private var model: SessionModel
    @Environment(\.dismiss) private var dismiss

    init(store: ProgressStore, queue: [Exercise]) {
        _model = StateObject(wrappedValue: SessionModel(store: store, queue: queue))
    }

    var body: some View {
        let ex = model.exercise
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .lastTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(model.queue.count > 1 ? "Exercise \(model.index + 1) of \(model.queue.count)" : "Exercise")
                        .font(.caption).foregroundStyle(.secondary).textCase(.uppercase)
                    Text(ex.name).font(.title2.bold())
                }
                Spacer()
                (Text("\(model.repsShown)").font(.largeTitle.bold())
                    + Text(" / \(model.setTotal)").font(.title2).foregroundColor(.secondary))
                    .monospacedDigit()
            }

            if FaceTracker.isSupported {
                ZStack(alignment: .topTrailing) {
                    FaceCameraView(session: model.tracker.session)
                    HoldRing(progress: model.ring, text: model.ringText, done: model.ringText == "✓")
                        .frame(width: 84, height: 84)
                        .padding(12)
                    if ex.sided && model.counter.state != .done, let side = model.counter.side {
                        Text("Your \(side.label)".uppercased())
                            .font(.headline)
                            .padding(.horizontal, 14).padding(.vertical, 8)
                            .background(Theme.accent, in: Capsule())
                            .foregroundStyle(.white)
                            .padding(12)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                    }
                    if !model.faceVisible {
                        Text("No face detected")
                            .font(.headline).foregroundStyle(.white)
                            .padding(10)
                            .background(.black.opacity(0.6), in: RoundedRectangle(cornerRadius: 10))
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                }
                .aspectRatio(3 / 4, contentMode: .fit)
                .frame(maxWidth: .infinity)
                .clipShape(RoundedRectangle(cornerRadius: 16))
            } else {
                Text("This iPhone can't do face tracking. Jaw Tracker needs an iPhone with Face ID (iPhone X or newer) or an A12 chip or newer.")
                    .padding()
                    .frame(maxWidth: .infinity, minHeight: 200)
                    .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
            }

            Text(ex.cue).font(.body)
            Text(model.status).font(.headline).foregroundStyle(Theme.accent)
                .accessibilityAddTraits(.updatesFrequently)

            Meter(value: model.meter)

            if model.store.settings.showDebug {
                Text(model.debugText).font(.system(size: 10, design: .monospaced)).foregroundStyle(.secondary)
            }

            if ex.measure != nil {
                HStack {
                    Stat(label: "Now", value: mm(model.nowMm, signed: ex.measure == .shift))
                    Stat(label: "This hold", value: mm(model.peakMm))
                    Stat(label: "Best today", value: model.bestToday)
                }
            }

            Spacer(minLength: 0)

            HStack {
                if ex.measure != nil {
                    Button("Re-zero") { model.rezero() }.buttonStyle(.bordered)
                }
                Button(model.index < model.queue.count - 1 ? "Skip" : "Finish") { model.next() }
                    .buttonStyle(.bordered)
                Spacer()
                Button("End", role: .destructive) { dismiss() }.buttonStyle(.bordered)
            }
        }
        .padding()
        .onAppear { model.start() }
        .onDisappear { model.stop() }
        .onChange(of: model.finished) { _, done in
            if done { dismiss() }
        }
    }

    private func mm(_ v: Double?, signed: Bool = false) -> String {
        guard let v else { return "–" }
        if signed {
            let dir = v > 0.5 ? " L" : v < -0.5 ? " R" : ""
            return String(format: "%.1f mm", abs(v)) + dir
        }
        return String(format: "%.1f mm", v)
    }
}

struct Stat: View {
    let label: String
    let value: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Text(value).font(.headline).monospacedDigit()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Detection strength. The tick mark at 75% is where a hold starts.
struct Meter: View {
    let value: Double

    var body: some View {
        VStack(spacing: 2) {
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.empty)
                    Capsule().fill(Theme.accent).frame(width: g.size.width * value)
                    Rectangle().fill(.primary).frame(width: 2).offset(x: g.size.width * 0.75)
                }
            }
            .frame(height: 12)
            HStack {
                Text("relaxed")
                Spacer()
                Text("detected").padding(.trailing, 0)
            }
            .font(.caption2)
            .foregroundStyle(.secondary)
        }
        .animation(.linear(duration: 0.08), value: value)
        .accessibilityHidden(true)
    }
}

struct HoldRing: View {
    let progress: Double
    let text: String
    let done: Bool

    var body: some View {
        ZStack {
            Circle().fill(.black.opacity(0.45))
            Circle().stroke(.white.opacity(0.25), lineWidth: 8)
            Circle()
                .trim(from: 0, to: progress)
                .stroke(done ? Theme.good : Color(red: 0.18, green: 0.83, blue: 0.75),
                        style: StrokeStyle(lineWidth: 8, lineCap: .round))
                .rotationEffect(.degrees(-90))
            Text(text).font(.title.bold()).foregroundStyle(.white).monospacedDigit()
        }
    }
}
