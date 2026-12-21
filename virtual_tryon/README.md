# FitRoom: virtual try-on

Upload a photo of yourself, add clothes by pasting a product link or uploading a picture, and see a realistic generated image of you wearing them. FitRoom also tells you which size to get, using the brand's own size guide.

## Running it

```bash
GEMINI_API_KEY=your-key node server.js
```

Then open http://localhost:3000. The server has no dependencies and needs Node 20 or newer. Get a key from Google AI Studio (aistudio.google.com/apikey). Image generation is not included in Google's free plan: billing must be turned on for the key's project, and each image is then charged.

Settings (environment variables):

| Name | Default | What it does |
|---|---|---|
| `GEMINI_API_KEY` | none | Required for try-ons and size lookups. |
| `PORT` | `3000` | Port to listen on. |
| `APP_PASSWORD` | none | Passcode visitors must enter. Always set this on a public host. |
| `TRYON_DAILY_LIMIT` | `100` | Most try-on images generated per day, across all visitors. |
| `TRYON_MODEL` | `gemini-3.1-flash-image` | Image model. The older `gemini-2.5-flash-image` is cheaper but often returned the photo unchanged in testing. |
| `DESCRIBE_MODEL` | `gemini-flash-latest` | Text and vision model for describing garments, checking results and reading size charts. |
| `LOOKUP_MODEL` | same as `DESCRIBE_MODEL` | Model used to look up brand size guides. |
| `TRYON_MOCK` | off | Set to `1` to run without a key; the "result" is your own photo. |

## How it works

1. **Your photo.** The browser shrinks it to at most 1536 px and keeps it in the browser for next time. It is sent to the server only to generate a try-on, and the server does not store it.
2. **Adding clothes.** Paste a product link and the server reads the product photos from the page's Open Graph and JSON-LD tags. A direct link to a photo also works. Uniqlo links are handled without visiting the page: photo addresses are built from the product number in the link. Some shops block automated visits; for those, upload the product photo or paste a copied image. This works for any brand.
3. **Which item is it?** Shop photos often show a whole outfit. A fast vision model works out which item is for sale and describes it, for example "bottom: black wide-leg pleated trousers". For Uniqlo it compares the color variants: the product is the item whose color changes. The type is shown on the garment and can be corrected.
4. **Try it on.** Your photo and up to three garment photos go to the image model with a direct instruction: replace this item, keep everything else. The result is then checked by the vision model, and regenerated once if the clothing did not change.

## Size advice

Enter height and weight, plus tape measurements if you have them. Without tape measurements, chest, waist and hips are estimated from height and weight using rough population averages (`js/sizing.js`). For each selected garment there are three sources, most trustworthy first:

- **A screenshot of the size chart on the product page.** A vision model reads the chart and compares it with your measurements. This is the exact chart for that item.
- **The brand's size guide, looked up by name.** The brand is filled in from the link when the shop is recognised (`js/brands.js` knows about 80 brands) and can be typed for any other brand. A model with web search finds the brand's published chart for that category, and the result is cached for 30 days. The chart used is shown so it can be checked. It is looked up by an AI model, so it can be wrong or out of date.
- **A typical US chart.** A rough fallback worked out in the browser.

The generated image shows the look, not the fit: it does not change with size.

## Putting it online

The app is a single Node web service with no dependencies, so any Node host works. On Render (render.com): create a Web Service from this repository, choose the branch that holds the app, set Root Directory to `virtual_tryon`, Build Command to `npm install` and Start Command to `npm start`, and set `GEMINI_API_KEY` and `APP_PASSWORD`.

## Safety notes

- The server fetches whatever link a visitor pastes, so it only fetches public `https` addresses and refuses private network addresses.
- With `APP_PASSWORD` set, every API route requires the passcode, kept in an HttpOnly cookie.
- Product pages that block automated visits are not worked around; the upload path is the alternative.

## Tests

```bash
npm test
```

## Ideas for next steps

- Show the same item in two sizes side by side, with the size guide numbers for each.
- Save outfits and results between visits, and share a result as a link.
- Let people sign in, so a hosted copy can limit use per person instead of one shared passcode.
- A "regenerate" button that keeps the best of several results.
- Shoes and accessories in size advice.
