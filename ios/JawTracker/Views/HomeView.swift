import SwiftUI

struct HomeView: View {
    @EnvironmentObject var store: ProgressStore
    @State private var sessionQueue: SessionQueue?

    struct SessionQueue: Identifiable {
        let id = UUID()
        let exercises: [Exercise]
    }

    var body: some View {
        let s = store.summary()
        let reps = store.settings.reps
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 12) {
                        HStack {
                            VStack(alignment: .leading) {
                                Text("Today").font(.caption).foregroundStyle(.secondary).textCase(.uppercase)
                                Text("\(s.fullSets) of \(s.target) sets").font(.title.bold())
                            }
                            Spacer()
                            SetPips(summary: s, reps: reps)
                        }
                        Button {
                            startSet()
                        } label: {
                            Text(s.fullSets >= s.target ? "All done today · start set \(s.fullSets + 1)" : "Start set \(s.fullSets + 1)")
                                .font(.headline)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 6)
                        }
                        .buttonStyle(.borderedProminent)
                        Text("A set is every exercise below, \(reps) holds of \(Int(store.settings.holdSec)) seconds each. Prop your phone up so your whole face is in view.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.vertical, 6)
                }

                Section("Exercises") {
                    ForEach(s.perExercise) { e in
                        let ex = Exercise.byId(e.id)!
                        Button {
                            sessionQueue = SessionQueue(exercises: [ex])
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(ex.name).foregroundStyle(.primary)
                                    let inSet = e.reps % max(1, reps)
                                    Text("\(e.sets)/\(s.target) sets" + (inSet > 0 ? " · \(inSet)/\(reps) reps into the next" : ""))
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                Image(systemName: "chevron.right").foregroundStyle(.tertiary)
                            }
                        }
                    }
                }

                Section("Best today") {
                    HStack {
                        RomTile(label: "Opening", value: s.bestOpen)
                        RomTile(label: "Left", value: s.bestLeft)
                        RomTile(label: "Right", value: s.bestRight)
                    }
                }
            }
            .navigationTitle("Jaw Tracker")
        }
        .fullScreenCover(item: $sessionQueue) { q in
            SessionView(store: store, queue: q.exercises)
        }
    }

    private func startSet() {
        // A guided set: every exercise that hasn't reached the next set number yet.
        let target = store.summary().fullSets + 1
        let queue = Exercise.all.filter { store.sets($0.id) < target }
        sessionQueue = SessionQueue(exercises: queue.isEmpty ? Exercise.all : queue)
    }
}

struct SetPips: View {
    let summary: DaySummary
    let reps: Int

    var body: some View {
        let startedNext = summary.perExercise.contains { $0.reps > summary.fullSets * reps }
        HStack(spacing: 6) {
            ForEach(0..<summary.target, id: \.self) { i in
                RoundedRectangle(cornerRadius: 4)
                    .fill(i < summary.fullSets ? Theme.good : (i == summary.fullSets && startedNext ? Theme.warn : Theme.empty))
                    .frame(width: 14, height: 14)
            }
        }
        .accessibilityElement()
        .accessibilityLabel("\(summary.fullSets) of \(summary.target) sets done")
    }
}

struct RomTile: View {
    let label: String
    let value: Double?

    var body: some View {
        VStack(spacing: 2) {
            Text(value.map { String(format: "%.1f", $0) } ?? "–").font(.title3.bold()).monospacedDigit()
            Text("\(label) (mm)").font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
    }
}
