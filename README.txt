TESSERA  v1.0  (23 December 2026)
A photo review tool: tone, colour, subject and sharpness for one frame, and consistency across an album.
Designed and directed by Mike Kingdon. Built by Claude (Anthropic).

Everything runs in your browser. Photos are never uploaded. No internet connection is needed.

OPTION 1: Tessera.html  (recommended)
  One file, about 21 MB. Double-click it to open in Chrome, Edge, Firefox or Safari.
  Copy it anywhere (USB stick, another computer) and it still works.
  Subject detection takes about 2 seconds per photo the first time it loads.

OPTION 2: Tessera-web\  (folder)
  The same app as separate files, for putting on a website or a local web server.
  Upload the whole folder to any static host (GitHub Pages, Netlify, Cloudflare Pages, your own server)
  and open index.html there. Needs a web server: opening index.html straight from disk will not load
  the subject model, because browsers block local file reads.
  To try it locally without installing anything extra, from inside the Tessera-web folder run:
      python -m http.server 8080
  then open http://localhost:8080 .  (Requires Python.)

Notes
  - Colour numbers assume sRGB images (your Lightroom exports) on an uncalibrated display.
  - Third-party parts: ONNX Runtime Web (MIT) and the U2-Netp model (Apache 2.0), both bundled.
