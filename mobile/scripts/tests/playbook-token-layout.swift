// Run on a simulator screenshot containing the named playbook and its overflow count.
// swift scripts/tests/playbook-token-layout.swift capture.png "Core Tech Rotation" "+5"
import Foundation
import Vision

guard CommandLine.arguments.count == 4 else { fatalError("Expected screenshot, playbook title and overflow count") }
let request = VNRecognizeTextRequest()
request.usesLanguageCorrection = false
try VNImageRequestHandler(url: URL(fileURLWithPath: CommandLine.arguments[1])).perform([request])
func bounds(of label: String) -> CGRect {
    for result in request.results ?? [] {
        guard let text = result.topCandidates(1).first,
              let range = text.string.range(of: label),
              let box = try? text.boundingBox(for: range) else { continue }
        return box.boundingBox
    }
    fatalError("Missing visible text: " + label)
}
let title = bounds(of: CommandLine.arguments[2])
let badge = bounds(of: CommandLine.arguments[3])
// Vision coordinates increase upward. The badge belongs directly beneath this playbook's text.
precondition(badge.maxY < title.minY && title.minY - badge.maxY < 0.12, "Token count must sit beneath its playbook title")
