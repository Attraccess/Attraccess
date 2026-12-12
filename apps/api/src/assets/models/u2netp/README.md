# U²-Netp

`u2netp.onnx` is the small U²-Net salient object detection model ("U²-Netp", 4.7 MB). The server runs it on the CPU
to find the main object of an uploaded resource picture, so the Attractap Touch reader can crop around it
(`apps/api/src/attractap/reader-images/`).

- Source: https://github.com/xuebinqin/U-2-Net (Qin et al., "U²-Net: Going Deeper with Nested U-Structure for Salient
  Object Detection", Pattern Recognition 2020). The ONNX export is the copy in the rembg release `v0.0.0`:
  https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx
- Licence: Apache License 2.0, see `LICENSE` (the licence of the U-2-Net repository).
- Size: 4,574,861 bytes
- SHA-256: `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8`

The file is vendored, never downloaded at build or run time. The server checks the SHA-256 before it loads the model.
