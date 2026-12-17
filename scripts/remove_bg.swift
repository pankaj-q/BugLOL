// Removes the background from one image using macOS Vision foreground segmentation.
// Usage: remove_bg <input-image> <output.png>
// Output is an RGBA PNG with a transparent background. Dev-only asset helper.

import Foundation
import Vision
import CoreImage
import CoreGraphics

guard CommandLine.arguments.count == 3 else {
    FileHandle.standardError.write("usage: remove_bg <input> <output.png>\n".data(using: .utf8)!)
    exit(2)
}
let inputURL = URL(fileURLWithPath: CommandLine.arguments[1])
let outputURL = URL(fileURLWithPath: CommandLine.arguments[2])

guard let ciImage = CIImage(contentsOf: inputURL) else {
    FileHandle.standardError.write("cannot read input\n".data(using: .utf8)!)
    exit(3)
}

let handler = VNImageRequestHandler(ciImage: ciImage, options: [:])
let request = VNGenerateForegroundInstanceMaskRequest()
do {
    try handler.perform([request])
} catch {
    FileHandle.standardError.write("vision failed: \(error)\n".data(using: .utf8)!)
    exit(4)
}
guard let result = request.results?.first else {
    FileHandle.standardError.write("no foreground instance found\n".data(using: .utf8)!)
    exit(5)
}

let maskBuffer: CVPixelBuffer
do {
    maskBuffer = try result.generateScaledMaskForImage(forInstances: result.allInstances, from: handler)
} catch {
    FileHandle.standardError.write("mask failed: \(error)\n".data(using: .utf8)!)
    exit(6)
}

let mask = CIImage(cvPixelBuffer: maskBuffer)
let clear = CIImage(color: .clear).cropped(to: ciImage.extent)
let cutout = ciImage.applyingFilter("CIBlendWithMask", parameters: [
    kCIInputBackgroundImageKey: clear,
    kCIInputMaskImageKey: mask,
])

guard let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) else { exit(7) }
do {
    try CIContext().writePNGRepresentation(of: cutout, to: outputURL, format: .RGBA8, colorSpace: colorSpace)
} catch {
    FileHandle.standardError.write("write failed: \(error)\n".data(using: .utf8)!)
    exit(8)
}
