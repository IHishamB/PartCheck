# Order check-in

A phone web app for receiving parts orders (e.g. Digi-Key):

1. **Load the packing list.** Scan the square Data Matrix code on each line with the live camera, or import the Digi-Key PDF / Excel, or paste text.
2. **Scan every bag.** Point the camera at the Data Matrix on the bag label. The app matches it to its line, checks the quantity, beeps or vibrates, and marks the line.
3. **Export** an Excel report (Summary / Lines / Not on list) or a CSV.

Everything runs in the browser. Orders are saved in the phone's browser storage (localStorage), so they stay on that phone and in that browser.

## Files

| File | What it is |
|---|---|
| `index.html` | Page layout |
| `styles.css` | Styles |
| `app.js` | All logic: camera, code parsing, matching, import, export |
| `manifest.webmanifest`, `icon.svg` | Lets you "Add to Home screen" as an app |
| `sw.js` | Keeps a copy for when the network is weak |
| `vendor/zxing-wasm-reader.js`, `vendor/zxing_reader.wasm` | zxing-cpp barcode reader (WebAssembly), reads Data Matrix well on every phone |
| `vendor/xlsx.full.min.js` | SheetJS, for Excel import and export |

pdf.js (for PDF import) loads from cdnjs only when you pick a PDF.

## Publish on GitHub Pages

The camera only works over **https**, and GitHub Pages gives you that for free.

1. Create a new repository on GitHub, e.g. `intem-scanner` (Public, or Private if your plan allows Pages for private repos).
2. Upload all the files in this folder to the root of the repo, either by dragging them into "Add file → Upload files" or with git:
   ```
   git init
   git add .
   git commit -m "Order check-in app"
   git branch -M main
   git remote add origin https://github.com/<your-user>/intem-scanner.git
   git push -u origin main
   ```
3. On the repo, open **Settings → Pages**. Under "Build and deployment", set Source to **Deploy from a branch**, then Branch to **main** and folder **/ (root)**, then click **Save**.
4. After about a minute the site is live at `https://<your-user>.github.io/intem-scanner/`.
5. Open it in Chrome on the phone and allow the camera. You can use the Chrome menu's **Add to Home screen** to open it like an app.

To update the app later, change the files and push again. If the phone still shows the old version, reload the page.

## Notes

- **Reading:** the app uses the phone's built-in barcode reader where there is one (Android Chrome) plus the zxing-cpp reader on every browser. Hold the phone so the code is inside the white box, with a little white space around it.
- **Digi-Key bag labels:** the big Data Matrix carries the Digi-Key part number (`P` / `30P`), the manufacturer part number (`1P`), the sales order (`1K`), the invoice (`10K`) and the quantity (`Q`).
- **Matching:** bag codes are matched by the Digi-Key part number or the manufacturer part number. The packing list's Data Matrix codes carry the manufacturer part number and quantity.
- **Quantity:** if a code has no quantity (`Q`), the line is marked "qty not counted". Tap the line to enter the count.
- **Codes that are ignored while scanning items:** plain number codes (box or order numbers) never count as an item.
