# Tessera

Review your photos: tone, colour, subject and sharpness for one frame, and consistency across an album.

Everything runs in your browser. Your photos are never uploaded. Nothing to install.

## Get it

1. On this page, click the green **Code** button, then **Download ZIP**.
2. Unzip it.
3. Double-click **Tessera.html**. It opens in Chrome, Edge, Firefox or Safari.

## Look at one photo

Click **Add photos**, or drop JPEG, PNG or WebP files onto the page.

- **Views:** Original, Zones, Clipping, Subject, Saliency, Sharpness
- **Scopes:** Histogram, RGB parade, Vectorscope
- **Guides:** Thirds, Golden, Diagonals, Subject box
- **Probe** (press **P**): hover over the photo to see where that spot sits on the scopes
- **Left / right arrows:** previous or next photo

## Check an album

Open the **Album** tab. Photos that drift from the rest in colour or tone are flagged.

- Star your best-graded photos to measure everything against them.
- **Compare mode** puts 2 to 4 photos side by side.
- Use at least 5 photos. It is designed for up to about 30.

A flag means "have a look", not "this is wrong". The scene itself changes the numbers.

## Good to know

Colour figures assume sRGB images (normal Lightroom exports) on an uncalibrated screen.

## Putting it on a website

Upload the **Tessera-web** folder to any static web host and open `index.html` there. It will not fully work if opened straight from your disk.

To try it on your own computer (needs Python), run `python -m http.server 8080` inside the Tessera-web folder, then open http://localhost:8080.

## Credits

Concept, direction and testing: **Mike Kingdon**, [takingthemike.com](https://www.takingthemike.com), [@taking_the_mike](https://www.instagram.com/taking_the_mike)
Design and engineering: **Claude** (Anthropic)

Free to use and share under the [MIT licence](LICENSE). Includes ONNX Runtime Web (MIT) and U²-Netp (Apache 2.0).
